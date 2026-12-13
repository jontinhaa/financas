/**
 * Frases de "antes de comprar" (ADR 0026), sem IA (regra 6):
 *
 * - simulação: "posso comprar um celular de 2.400 em 10x no inter?",
 *   "cabe um fone de 300?", "à vista 2200 ou 10x de 240?";
 * - desejo: "quero um fone de 300", "guarda na geladeira: tênis 450".
 *
 * Quem chama confere estas frases ANTES do lançamento por frase: elas têm
 * valor e, sem isso, "posso comprar um celular 2400" viraria gasto pendente.
 */
import { normalizeText } from '../import/normalize.ts'
import { parseBRL, type Cents } from '../money.ts'
import { MAX_SIMULATED_INSTALLMENTS } from './simulate.ts'

/** Tamanho máximo do nome do desejo (o mesmo da coluna wishes.title). */
export const WISH_TITLE_MAX_LENGTH = 80

export interface PurchaseAccount {
  id: string
  name: string
}

export type AccountMatch =
  { kind: 'none' } | { kind: 'one'; accountId: string } | { kind: 'ambiguous' }

export interface PurchaseQuestion {
  kind: 'purchase'
  /** O que é ("celular"); vazio = não disse. */
  item: string
  /** Total da compra (positivo); null = não disse o preço. */
  totalCents: Cents | null
  /** Parcelas; null = não disse (à vista). Pode passar de 48: quem chama avisa. */
  installments: number | null
  /** Preço à vista citado ("à vista 2200 ou 10x"); null = não citou. */
  cashCents: Cents | null
  /** Desconto à vista em pontos-base ("8% de desconto" = 800); null = não citou. */
  discountBp: number | null
  account: AccountMatch
}

export interface WishPhrase {
  kind: 'wish'
  title: string
  /** null = não disse o preço (quem chama pede). */
  amountCents: Cents | null
  installments: number | null
  account: AccountMatch
}

export type BeforeBuyingPhrase = PurchaseQuestion | WishPhrase

interface Token {
  raw: string
  norm: string
}

function tokenize(text: string): Token[] {
  return text
    .split(/\s+/)
    .map((piece) => piece.replace(/^[^\p{L}\p{N}%$]+/u, '').replace(/[^\p{L}\p{N}%]+$/u, ''))
    .filter((raw) => raw !== '')
    .map((raw) => ({ raw, norm: normalizeText(raw) }))
}

const PURCHASE_OPENERS = [
  'posso comprar',
  'da pra comprar',
  'da para comprar',
  'consigo comprar',
  'cabe comprar',
  'cabe no bolso',
  'vale comprar',
  'devo comprar',
]
/** "geladeira" sozinho não abre desejo: "geladeira nova 2000 casas bahia" é gasto. */
const WISH_OPENERS = ['guarda na geladeira', 'guardar na geladeira', 'bota na geladeira', 'quero']
/** "quero saber quanto gastei" é pergunta e "quero pagar 50 de luz" é gasto, não desejo. */
const NOT_A_WISH = new Set([
  'saber',
  'ver',
  'perguntar',
  'lancar',
  'entender',
  'que',
  'mais',
  'pagar',
  'gastar',
  'fazer',
  'receber',
  'transferir',
  'mandar',
  'enviar',
])
const ARTICLES = new Set(['um', 'uma', 'o', 'a', 'uns', 'umas', 'os', 'as'])
const LINK_WORDS = new Set(['de', 'do', 'da', 'por', 'no', 'na', 'em', 'com', 'pra', 'para', 'e'])
const CASH_WORDS = new Set(['vista'])
const GENERIC_ACCOUNT_WORDS = new Set([
  'conta',
  'cartao',
  'credito',
  'debito',
  'corrente',
  'poupanca',
  'banco',
  'carteira',
])

const INSTALLMENTS_X = /^(\d{1,3})x$/
const PERCENT = /^(\d{1,2})(?:[.,](\d{1,2}))?%$/
const AMOUNT = /^(r\$)?\d[\d.,]*$/i

function openerLength(norm: string, openers: readonly string[]): number {
  for (const opener of openers) {
    if (norm === opener || norm.startsWith(`${opener} `)) return opener.split(' ').length
  }
  return 0
}

/** "2 mil" e "1,5 mil" em centavos inteiros. */
function amountAt(tokens: readonly Token[], index: number): { cents: Cents; size: number } | null {
  const token = tokens[index]
  if (token === undefined || !AMOUNT.test(token.raw)) return null
  const cents = parseBRL(token.raw)
  if (cents === null || cents <= 0) return null
  if (tokens[index + 1]?.norm === 'mil') {
    const thousand = cents * 1000
    return Number.isSafeInteger(thousand) ? { cents: thousand, size: 2 } : null
  }
  const unit = tokens[index + 1]?.norm
  return { cents, size: unit === 'reais' || unit === 'real' || unit === 'conto' ? 2 : 1 }
}

/** "10x", "10 x", "em 10 vezes", "10 parcelas". */
function installmentsAt(
  tokens: readonly Token[],
  index: number,
): { count: number; size: number } | null {
  const token = tokens[index]
  if (token === undefined) return null
  const glued = INSTALLMENTS_X.exec(token.norm)
  if (glued !== null) return { count: Number(glued[1]), size: 1 }
  if (/^\d{1,3}$/.test(token.norm)) {
    const next = tokens[index + 1]?.norm
    if (next === 'x' || next === 'vezes' || next === 'parcelas' || next === 'vez') {
      return { count: Number(token.norm), size: 2 }
    }
  }
  return null
}

export function matchAccount(
  tokens: readonly Token[],
  accounts: readonly PurchaseAccount[],
): AccountMatch {
  const words = tokens.map((t) => t.norm).filter((w) => w !== '')
  const text = ` ${words.join(' ')} `
  const full = accounts.filter((a) => {
    const name = normalizeText(a.name)
    return name !== '' && text.includes(` ${name} `)
  })
  if (full.length === 1 && full[0] !== undefined) return { kind: 'one', accountId: full[0].id }
  if (full.length > 1) {
    // "cartão inter" e "inter": o nome que contém o outro vence. Dois nomes
    // independentes ("inter ou nubank") são ambíguos.
    const names = full.map((a) => normalizeText(a.name))
    const best = full.filter((_, i) =>
      names.every((other, j) => j === i || !` ${other} `.includes(` ${names[i] ?? ''} `)),
    )
    return best.length === 1 && best[0] !== undefined
      ? { kind: 'one', accountId: best[0].id }
      : { kind: 'ambiguous' }
  }
  const found = new Set<string>()
  for (const word of words) {
    if (word.length < 3 || GENERIC_ACCOUNT_WORDS.has(word)) continue
    for (const account of accounts) {
      if (normalizeText(account.name).split(' ').includes(word)) found.add(account.id)
    }
  }
  if (found.size === 1) return { kind: 'one', accountId: [...found][0] ?? '' }
  return found.size === 0 ? { kind: 'none' } : { kind: 'ambiguous' }
}

/**
 * O nome da coisa: as palavras do começo até o primeiro número ou ligação +
 * número. Número que faz parte do nome ("iphone 15", `nameNumbers`, índices
 * em `tokens`) não corta.
 */
function itemOf(
  tokens: readonly Token[],
  accountWords: ReadonlySet<string>,
  nameNumbers: ReadonlySet<number> = new Set(),
): string {
  const words: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === undefined) break
    if (nameNumbers.has(i)) {
      words.push(token.raw)
      continue
    }
    if (/\d/.test(token.norm) || CASH_WORDS.has(token.norm)) break
    if (token.norm === 'a' && tokens[i + 1]?.norm === 'vista') break
    if (LINK_WORDS.has(token.norm) && /\d/.test(tokens[i + 1]?.norm ?? '')) break
    if (accountWords.has(token.norm) && LINK_WORDS.has(tokens[i - 1]?.norm ?? '')) {
      words.pop()
      break
    }
    words.push(token.raw)
  }
  while (words.length > 0 && ARTICLES.has(normalizeText(words[0] ?? ''))) words.shift()
  while (words.length > 0 && LINK_WORDS.has(normalizeText(words.at(-1) ?? ''))) words.pop()
  return words.join(' ').slice(0, WISH_TITLE_MAX_LENGTH).trim()
}

interface Amounts {
  amounts: { cents: Cents; index: number }[]
  installments: number | null
  installmentIndex: number
  discountBp: number | null
}

function scanAmounts(tokens: readonly Token[]): Amounts {
  const amounts: { cents: Cents; index: number }[] = []
  let installments: number | null = null
  let installmentIndex = -1
  let discountBp: number | null = null
  for (let i = 0; i < tokens.length; i++) {
    const parcels = installmentsAt(tokens, i)
    if (parcels !== null) {
      installments = parcels.count
      installmentIndex = i
      i += parcels.size - 1
      continue
    }
    const percent = PERCENT.exec(tokens[i]?.raw ?? '')
    if (percent !== null) {
      discountBp = Number(percent[1]) * 100 + Number((percent[2] ?? '').padEnd(2, '0'))
      continue
    }
    const amount = amountAt(tokens, i)
    if (amount !== null) {
      amounts.push({ cents: amount.cents, index: i })
      i += amount.size - 1
    }
  }
  return { amounts, installments, installmentIndex, discountBp }
}

interface Pricing {
  totalCents: Cents | null
  cashCents: Cents | null
  /** Números antes do preço que não são valor: parte do nome ("iphone 15"). */
  nameNumbers: Set<number>
}

/**
 * Qual número é o preço. "10x de 240" = a parcela (total = 240 × 10); "à vista
 * 2200 ou 10x" = o preço à vista. Do resto, vale o último número depois de
 * "de", "por" ou "R$"; sem nenhum assim, o último número.
 */
function pricing(
  tokens: readonly Token[],
  scan: Amounts,
  cashIndex: number,
  isComparison: boolean,
): Pricing {
  const { amounts, installments, installmentIndex } = scan
  const perParcel =
    installments === null
      ? undefined
      : amounts.find(
          (a) =>
            a.index === installmentIndex + 2 &&
            ['de', 'por'].includes(tokens[installmentIndex + 1]?.norm ?? ''),
        )
  const cash = isComparison
    ? amounts.find((a) => a !== perParcel && Math.abs(a.index - cashIndex) <= 3)
    : undefined
  const candidates = amounts.filter((a) => a !== perParcel && a !== cash)
  const marked = candidates.filter(
    (a) =>
      /^r\$/i.test(tokens[a.index]?.raw ?? '') ||
      ['de', 'por', 'r$'].includes(tokens[a.index - 1]?.norm ?? ''),
  )
  const price = marked.at(-1) ?? candidates.at(-1)

  let totalCents: Cents | null
  if (perParcel !== undefined && installments !== null) {
    const total = perParcel.cents * installments
    totalCents = Number.isSafeInteger(total) ? total : null
  } else {
    totalCents = price?.cents ?? null
  }
  const valueIndexes = [perParcel, cash, price].flatMap((a) => (a === undefined ? [] : [a.index]))
  const firstValue = Math.min(...valueIndexes, installmentIndex < 0 ? Infinity : installmentIndex)
  const nameNumbers = new Set(
    candidates.filter((a) => a !== price && a.index < firstValue).map((a) => a.index),
  )
  return { totalCents, cashCents: cash?.cents ?? null, nameNumbers }
}

/** Índices de `tokens` vistos a partir de `skip`. */
const shifted = (indexes: ReadonlySet<number>, skip: number) =>
  new Set([...indexes].map((i) => i - skip))

function hasCashMention(tokens: readonly Token[]): number {
  return tokens.findIndex((t) => t.norm === 'vista')
}

/**
 * Lê uma frase de "antes de comprar". null = não é uma delas (segue para o
 * lançamento ou para a pergunta).
 */
export function parseBeforeBuying(
  text: string,
  accounts: readonly PurchaseAccount[],
): BeforeBuyingPhrase | null {
  const tokens = tokenize(text)
  const norm = tokens.map((t) => t.norm).join(' ')
  if (norm === '') return null

  const accountWords = new Set(accounts.flatMap((a) => normalizeText(a.name).split(' ')))
  const scan = scanAmounts(tokens)
  const cashIndex = hasCashMention(tokens)
  const isComparison =
    cashIndex >= 0 &&
    scan.installments !== null &&
    scan.amounts.length >= 1 &&
    norm.includes(' ou ')

  const purchaseOpen = openerLength(norm, PURCHASE_OPENERS)
  const startsWithCabe = norm.startsWith('cabe ')
  if (purchaseOpen > 0 || startsWithCabe || isComparison) {
    const skip = purchaseOpen > 0 ? purchaseOpen : startsWithCabe ? 1 : 0
    const rest = tokens.slice(skip)
    const { installments, discountBp } = scan
    const { totalCents, cashCents, nameNumbers } = pricing(tokens, scan, cashIndex, isComparison)
    const item = itemOf(rest, accountWords, shifted(nameNumbers, skip))
    const account = matchAccount(rest, accounts)
    return {
      kind: 'purchase',
      item,
      totalCents,
      installments,
      cashCents,
      discountBp: discountBp !== null && discountBp > 0 && discountBp < 10000 ? discountBp : null,
      account,
    }
  }

  // "geladeira: tênis 450" abre desejo; "geladeira nova 2000" é gasto.
  const wishOpen = /^\s*geladeira\s*:/i.test(text) ? 1 : openerLength(norm, WISH_OPENERS)
  if (wishOpen > 0) {
    const rest = tokens.slice(wishOpen)
    if (rest.length === 0 || NOT_A_WISH.has(rest[0]?.norm ?? '')) return null
    const { totalCents, nameNumbers } = pricing(tokens, scan, cashIndex, false)
    const title = itemOf(rest, accountWords, shifted(nameNumbers, wishOpen))
    if (title === '') return null
    return {
      kind: 'wish',
      title,
      amountCents: totalCents,
      installments: scan.installments,
      account: matchAccount(rest, accounts),
    }
  }
  return null
}

/** Parcelas válidas para simular (1 a 48). */
export function isSimulatedInstallments(count: number): boolean {
  return Number.isSafeInteger(count) && count >= 1 && count <= MAX_SIMULATED_INSTALLMENTS
}
