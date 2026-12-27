/**
 * Parser local de frases de lançamento (regra 6 do AGENTS.md, ADR 0009 e 0018).
 *
 * "almoço 32 inter" vira um gasto de R$ 32,00 na conta Inter, hoje, com a
 * descrição "Almoço". Sem IA e sem rede: a IA (fatia 8) só entra quando isto
 * aqui não entende. Quem grava é o servidor; o resultado ainda passa pelo
 * transactionInputSchema e entra pendente na fila de revisão.
 *
 * O que entende:
 * - valor: um número só ("32", "32,50", "R$ 32", "1.234,56", "+200");
 * - conta: o nome de uma conta ativa ("inter", "cartão inter", "itau");
 *   Com "crédito" ou "débito" na frase, "inter" escolhe o cartão ou a conta;
 * - data: "hoje" (padrão), "ontem", "anteontem", "dia 5", "05/12", "05/12/2026";
 * - receita: "recebi ...", "ganhei ...", "salário 2000", "estorno 30 loja", o nome
 *   de uma categoria de receita ou valor com "+";
 * - categoria: a regra aprendida com as correções e, sem ela, uma palavra igual
 *   ao nome de uma categoria ("mercado 120").
 *
 * Dinheiro entre contas ("transferi 200 pro itaú"), fatura paga, compra
 * parcelada e data que ainda não chegou não são um gasto comum: o parser diz
 * qual é o caso e devolve o que leu (`partial`), para a tela abrir preenchida.
 */
import {
  DESCRIPTION_MAX_LENGTH,
  MAX_AMOUNT_CENTS,
  MIN_TRANSACTION_DATE,
} from '../ledger/transaction.ts'
import type { AccountKind, TransactionKind } from '../ledger/kinds.ts'
import { parseBRL, type Cents } from '../money.ts'
import { addDays, isLocalDate, type LocalDate } from '../time.ts'
import { normalizeText } from '../import/normalize.ts'
import { suggestCategory, type CategoryRule } from '../import/rules.ts'

/** Frase mais longa que o parser aceita (a mensagem inteira). */
export const PHRASE_MAX_LENGTH = 300

export interface PhraseAccount {
  id: string
  name: string
  /** Sem o tipo, "crédito" e "fatura" não ajudam a escolher a conta. */
  kind?: AccountKind
}

export interface PhraseCategory {
  id: string
  name: string
  kind: TransactionKind
  archivedAt: string | null
}

export interface PhraseContext {
  /** Hoje em Belém. */
  today: LocalDate
  /** Só as contas ativas. */
  accounts: readonly PhraseAccount[]
  categories: readonly PhraseCategory[]
  rules: readonly CategoryRule[]
  /** Conta usada quando a frase não cita nenhuma (a última do bot). */
  fallbackAccountId: string | null
}

export interface ParsedEntry {
  kind: TransactionKind
  /** Com sinal: gasto negativo, receita positiva. */
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  accountId: string
  /** A frase citou a conta (false = veio da conta de reserva). */
  accountFromPhrase: boolean
  categoryId: string | null
}

export type PhraseFailure =
  | 'empty'
  | 'too_long'
  | 'no_amount'
  | 'ambiguous_amount'
  | 'installments'
  | 'invalid_date'
  | 'future_date'
  | 'no_description'
  | 'ambiguous_account'
  | 'needs_account'
  /** Dinheiro entre contas da própria pessoa: não é gasto nem receita. */
  | 'transfer'
  /** Fatura do cartão paga: transferência da conta para o cartão. */
  | 'card_payment'

/** O que deu para ler de uma frase que não vira lançamento sozinha. */
export interface PhrasePartial {
  kind: TransactionKind | 'transfer'
  /** Sempre positivo; null = não achou o valor. */
  cents: Cents | null
  occurredOn: LocalDate
  description: string
  accountId: string | null
  /** Só transferência: para onde vai. */
  toAccountId: string | null
  categoryId: string | null
  /** 1 = à vista. */
  installments: number
}

export type PhraseResult =
  { ok: true; entry: ParsedEntry } | { ok: false; reason: PhraseFailure; partial?: PhrasePartial }

interface Token {
  /** Como a pessoa digitou (vai para a descrição). */
  raw: string
  /** Normalizado para comparar ("Itaú," → "itau"). */
  norm: string
  used: boolean
}

/** Palavras que marcam receita. Saem da descrição. */
const INCOME_WORDS = new Set(['recebi', 'recebido', 'recebida', 'ganhei', 'entrou', 'caiu'])

/** Também marcam receita, mas são o nome dela: ficam na descrição. */
const INCOME_NOUNS = new Set([
  'salario',
  'estorno',
  'reembolso',
  'cashback',
  'rendimento',
  'rendimentos',
  'mesada',
  'vendi',
])

/** O que os outros fazem com a pessoa: "bia me devolveu 40", "me pagaram 300". */
const GIVEN_TO_ME = new Set([
  'devolveu',
  'devolveram',
  'pagou',
  'pagaram',
  'mandou',
  'mandaram',
  'deu',
  'deram',
  'transferiu',
  'transferiram',
  'depositou',
  'depositaram',
  'reembolsou',
  'reembolsaram',
])

/** Destes, nem precisa do "me": "a loja devolveu 40" é dinheiro que voltou. */
const GIVEN_BACK = new Set(['devolveu', 'devolveram', 'reembolsou', 'reembolsaram'])

/** "Transferi", "transferência": dinheiro saindo de uma conta para outra. */
const TRANSFER_WORDS = new Set(['transferi', 'transferencia', 'transferir'])

/** Só vira transferência se o destino for uma conta da pessoa ("mandei 50 pra bia" é gasto). */
const MOVE_WORDS = new Set(['passei', 'mandei', 'guardei', 'coloquei', 'depositei', 'movi'])

const FROM_WORDS = new Set(['do', 'da', 'de', 'pelo', 'pela'])
const TO_WORDS = new Set(['pra', 'pro', 'para', 'ao'])
const MINE = new Set(['minha', 'meu'])

/** Palavras genéricas de nome de conta: sozinhas, não escolhem conta. */
const GENERIC_ACCOUNT_WORDS = new Set([
  'conta',
  'cartao',
  'credito',
  'debito',
  'corrente',
  'poupanca',
  'banco',
  'carteira',
  'de',
  'do',
  'da',
  'no',
  'na',
])

/** Palavras de ligação que saem da descrição quando sobram nas pontas. */
const FILLER_WORDS = new Set([
  'de',
  'do',
  'da',
  'no',
  'na',
  'em',
  'com',
  'pra',
  'pro',
  'para',
  'ao',
  'pelo',
  'pela',
])

/** Artigo que sobra no começo: "paguei a luz 100" é "Luz". */
const ARTICLES = new Set(['o', 'a', 'os', 'as'])

/** "32 reais", "50 conto": a unidade depois do valor sai da descrição. */
const CURRENCY_WORDS = new Set(['real', 'reais', 'conto', 'contos'])

/** Verbos que abrem a frase falada ("gastei 40 no açaí"). Saem da descrição. */
const OPENING_VERBS = new Set(['gastei', 'paguei', 'comprei', 'mandei', 'passei', 'dei'])

/** Meio de pagamento solto no fim ("no débito", "no pix"). Sai da descrição. */
const PAYMENT_WORDS = new Set(['debito', 'credito', 'pix', 'cartao', 'dinheiro'])

const INSTALLMENTS = /^(\d{1,3})x$/
const MAX_INSTALLMENTS = 99
const AMOUNT_TOKEN = /^[+-]?(r\$)?\d[\d.,]*$/i
const SLASH_DATE = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/
const DAY_NUMBER = /^\d{1,2}$/

const pad = (n: number) => String(n).padStart(2, '0')

/** Tira pontuação das pontas ("32," → "32", "(inter)" → "inter"). */
function trimPunctuation(text: string): string {
  return text.replace(/^[^\p{L}\p{N}+\-$]+/u, '').replace(/[^\p{L}\p{N}]+$/u, '')
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  for (const piece of text.split(/\s+/)) {
    const raw = trimPunctuation(piece)
    if (raw === '') continue
    tokens.push({ raw, norm: normalizeText(raw), used: false })
  }
  return tokens
}

/** "dia 5": o dia 5 mais recente que não está no futuro. */
function recentDay(day: number, today: LocalDate): LocalDate | null {
  if (day < 1 || day > 31) return null
  const [y = 0, m = 1, d = 1] = today.split('-').map(Number)
  let year = y
  let month = m
  if (day > d) {
    month -= 1
    if (month === 0) {
      month = 12
      year -= 1
    }
  }
  const date = `${String(year)}-${pad(month)}-${pad(day)}`
  return isLocalDate(date) ? date : null
}

/** "05/12" (o mais recente, sem futuro) ou "05/12/2026" / "05/12/26". */
function slashDate(match: RegExpExecArray, today: LocalDate): LocalDate | null {
  const day = Number(match[1])
  const month = Number(match[2])
  const yearText = match[3]
  if (yearText !== undefined) {
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText)
    const date = `${String(year)}-${pad(month)}-${pad(day)}`
    return isLocalDate(date) ? date : null
  }
  // Sem ano: a data mais recente que não está no futuro ("20/12" mandado em
  // 2 de janeiro é o dezembro que passou). Ano escrito no futuro continua
  // sendo recusado como data futura.
  const year = Number(today.slice(0, 4))
  const date = `${String(year)}-${pad(month)}-${pad(day)}`
  if (!isLocalDate(date)) return null
  if (date <= today) return date
  const lastYear = `${String(year - 1)}-${pad(month)}-${pad(day)}`
  return isLocalDate(lastYear) ? lastYear : null
}

type DateFind = { ok: true; date: LocalDate } | { ok: false; reason: 'invalid_date' }

/** Acha e consome a data da frase. Sem data, hoje. */
function takeDate(tokens: Token[], today: LocalDate): DateFind {
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === undefined || token.used) continue
    if (token.norm === 'hoje') {
      token.used = true
      return { ok: true, date: today }
    }
    if (token.norm === 'ontem') {
      token.used = true
      return { ok: true, date: addDays(today, -1) }
    }
    if (token.norm === 'anteontem') {
      token.used = true
      return { ok: true, date: addDays(today, -2) }
    }
    if (token.norm === 'amanha') {
      const [after, of] = [tokens[i - 2], tokens[i - 1]]
      const later = after?.norm === 'depois' && of?.norm === 'de'
      for (const t of later ? [after, of, token] : [token]) t.used = true
      return { ok: true, date: addDays(today, later ? 2 : 1) }
    }
    const next = tokens[i + 1]
    if (token.norm === 'dia' && next !== undefined && !next.used && DAY_NUMBER.test(next.raw)) {
      token.used = true
      next.used = true
      const date = recentDay(Number(next.raw), today)
      return date === null ? { ok: false, reason: 'invalid_date' } : { ok: true, date }
    }
    const slash = SLASH_DATE.exec(token.raw)
    if (slash !== null) {
      token.used = true
      const date = slashDate(slash, today)
      return date === null ? { ok: false, reason: 'invalid_date' } : { ok: true, date }
    }
  }
  return { ok: true, date: today }
}

type AmountFind =
  | { ok: true; absoluteCents: Cents; plus: boolean }
  | { ok: false; reason: 'no_amount' | 'ambiguous_amount' }

/** Acha e consome o valor (e o "reais" logo depois dele). */
function takeAmount(tokens: Token[]): AmountFind {
  const found: { index: number; cents: Cents; plus: boolean }[] = []
  tokens.forEach((token, index) => {
    if (token.used || !AMOUNT_TOKEN.test(token.raw)) return
    const plus = token.raw.startsWith('+')
    const cents = parseBRL(plus ? token.raw.slice(1) : token.raw)
    if (cents === null || cents === 0) return
    found.push({ index, cents: Math.abs(cents), plus })
  })
  if (found.length === 0) return { ok: false, reason: 'no_amount' }
  if (found.length > 1) return { ok: false, reason: 'ambiguous_amount' }
  const [only] = found
  if (only === undefined) return { ok: false, reason: 'no_amount' }
  const token = tokens[only.index]
  if (token !== undefined) token.used = true
  let cents = only.cents
  let next = only.index + 1
  // "2 mil", "1,5 mil": multiplica em inteiro (centavos × 1000, sem float).
  const thousand = tokens[next]
  if (thousand !== undefined && !thousand.used && thousand.norm === 'mil') {
    thousand.used = true
    cents *= 1000
    if (!Number.isSafeInteger(cents)) return { ok: false, reason: 'no_amount' }
    next += 1
  }
  const unit = tokens[next]
  if (unit !== undefined && !unit.used && CURRENCY_WORDS.has(unit.norm)) unit.used = true
  return { ok: true, absoluteCents: cents, plus: only.plus }
}

type AccountFind =
  { ok: true; accountId: string | null } | { ok: false; reason: 'ambiguous_account' }

/**
 * Uma conta citada na frase: o nome inteiro (até 3 palavras seguidas:
 * "cartao inter") ou, sem isso, uma palavra que só uma conta tem ("nubank" em
 * "Nubank Roxinho"). Palavra que também é nome de categoria não escolhe conta
 * sozinha: "mercado 50" é gasto no mercado, não na conta "Mercado Pago".
 * Não consome nada; null = nenhuma conta citada.
 */
function findAccount(
  tokens: readonly Token[],
  accounts: readonly PhraseAccount[],
  categoryNames: ReadonlySet<string>,
): { matches: PhraseAccount[]; window: Token[] } | null {
  const byName = new Map<string, PhraseAccount[]>()
  for (const account of accounts) {
    const key = normalizeText(account.name)
    byName.set(key, [...(byName.get(key) ?? []), account])
  }

  for (let size = 3; size >= 1; size--) {
    for (let start = 0; start + size <= tokens.length; start++) {
      const window = tokens.slice(start, start + size)
      if (window.some((t) => t.used)) continue
      const matches = byName.get(window.map((t) => t.norm).join(' '))
      if (matches !== undefined) return { matches, window }
    }
  }

  for (const token of tokens) {
    if (token.used || token.norm.length < 3) continue
    if (GENERIC_ACCOUNT_WORDS.has(token.norm) || categoryNames.has(token.norm)) continue
    const matches = accounts.filter((a) => normalizeText(a.name).split(' ').includes(token.norm))
    if (matches.length > 0) return { matches, window: [token] }
  }
  return null
}

/** "crédito" e "débito" dizem de que tipo é a conta: cartão ou não. */
type PaymentHint = 'card' | 'bank' | 'cash' | null

function paymentHint(tokens: readonly Token[]): PaymentHint {
  // Na frente da frase é o nome do gasto: "crédito celular 20".
  const has = (word: string) => tokens.slice(1).some((t) => t.norm === word)
  // Antes do cartão: "cartão de débito" sai da conta.
  if (has('debito')) return 'bank'
  if (has('credito') || has('cartao')) return 'card'
  if (has('dinheiro')) return 'cash'
  return null
}

function fitsHint(account: PhraseAccount, hint: PaymentHint): boolean {
  if (account.kind === undefined) return false
  if (hint === 'card') return account.kind === 'credit_card'
  if (hint === 'cash') return account.kind === 'cash'
  return hint === 'bank' && account.kind === 'checking'
}

/**
 * Acha e consome a conta. Duas contas diferentes na mesma frase ("almoço 32
 * inter nubank") são ambíguas: o bot pergunta em vez de escolher a primeira.
 * Com "crédito" ou "débito", procura antes nas contas daquele tipo; sem nome
 * nenhum, a única daquele tipo serve.
 */
function takeAccount(
  tokens: Token[],
  accounts: readonly PhraseAccount[],
  categoryNames: ReadonlySet<string>,
): AccountFind {
  const hint = paymentHint(tokens)
  const pool = accounts.filter((a) => fitsHint(a, hint))
  const found =
    findAccount(tokens, pool, categoryNames) ?? findAccount(tokens, accounts, categoryNames)
  if (found === null) {
    // Disse que foi no cartão e há mais de um: melhor perguntar que cair no banco.
    if (hint === 'card' && pool.length > 1) return { ok: false, reason: 'ambiguous_account' }
    return { ok: true, accountId: pool.length === 1 ? (pool[0]?.id ?? null) : null }
  }
  const [account, ...others] = found.matches
  if (account === undefined || others.length > 0) return { ok: false, reason: 'ambiguous_account' }
  for (const t of found.window) t.used = true

  const another = findAccount(tokens, accounts, categoryNames)
  if (another?.matches.some((a) => a.id !== account.id) === true) {
    return { ok: false, reason: 'ambiguous_account' }
  }
  return { ok: true, accountId: account.id }
}

/** Sobrou alguma palavra que diz o que foi (nem ligação, nem meio de pagamento)? */
const saysWhat = (tokens: readonly Token[], ignore: ReadonlySet<string>) =>
  tokens.some(
    (t) =>
      !t.used &&
      !FILLER_WORDS.has(t.norm) &&
      !ARTICLES.has(t.norm) &&
      !GENERIC_ACCOUNT_WORDS.has(t.norm) &&
      !PAYMENT_WORDS.has(t.norm) &&
      !ignore.has(t.norm),
  )

/** "na poupança", quando a única poupança da pessoa tem outro nome ("Reserva"). */
function onlySavings(
  tokens: readonly Token[],
  accounts: readonly PhraseAccount[],
): { matches: PhraseAccount[]; window: Token[] } | null {
  const token = tokens.find((t) => !t.used && t.norm === 'poupanca')
  const matches = accounts.filter((a) => a.kind === 'savings')
  return token === undefined || matches.length !== 1 ? null : { matches, window: [token] }
}

interface Move {
  reason: 'transfer' | 'card_payment'
  fromId: string | null
  toId: string | null
}

const ONLY = <T>(list: readonly T[]): T | null => (list.length === 1 ? (list[0] ?? null) : null)

/**
 * A frase move dinheiro entre contas da pessoa? "transferi 200 do inter pro
 * itaú", "guardei 100 na poupança", "paguei a fatura 500 inter". Não consome
 * nada. Com um nome de fora na frase ("transferi 50 pra bia", "fatura da vivo
 * 80"), não é: null.
 */
function moveOf(tokens: readonly Token[], ctx: PhraseContext): Move | null {
  const copy = tokens.map((t) => ({ ...t }))
  const noNames = new Set<string>()
  const take = (
    pool: readonly PhraseAccount[],
  ): { id: string | null; from: boolean; to: boolean } | null => {
    const found = findAccount(copy, pool, noNames) ?? onlySavings(copy, pool)
    const [first] = found?.window ?? []
    if (found === null || first === undefined) return null
    let before = copy.indexOf(first) - 1
    while (before >= 0) {
      const norm = copy[before]?.norm ?? ''
      if (!ARTICLES.has(norm) && !MINE.has(norm) && !['conta', 'cartao', 'banco'].includes(norm))
        break
      before -= 1
    }
    for (const t of found.window) t.used = true
    const link = copy[before]?.norm ?? ''
    return {
      id: ONLY(found.matches)?.id ?? null,
      from: FROM_WORDS.has(link),
      to: TO_WORDS.has(link),
    }
  }

  const at = (word: string) => copy.findIndex((t) => t.norm === word)
  const cards = ctx.accounts.filter((a) => a.kind === 'credit_card')
  const paid = at('paguei')
  const paidCard =
    paid !== -1 &&
    (copy[ARTICLES.has(copy[paid + 1]?.norm ?? '') ? paid + 2 : paid + 1]?.norm ?? '') === 'cartao'
  if (cards.length > 0 && (at('fatura') !== -1 || paidCard)) {
    const card = take(cards)
    const from = take(ctx.accounts.filter((a) => a.kind !== 'credit_card'))
    if (saysWhat(copy, new Set(['fatura', 'paguei']))) return null
    // "fatura 500 inter" sem cartão Inter: o Inter é a conta que pagou.
    return {
      reason: 'card_payment',
      fromId: from?.id ?? null,
      toId: card === null ? (ONLY(cards)?.id ?? null) : card.id,
    }
  }

  const transfers = copy.some((t) => TRANSFER_WORDS.has(t.norm))
  const moves = copy.some((t) => MOVE_WORDS.has(t.norm))
  if (!transfers && !moves && at('pix') === -1) return null
  const mentions = [take(ctx.accounts), take(ctx.accounts)].filter((m) => m !== null)
  if (saysWhat(copy, new Set([...TRANSFER_WORDS, ...MOVE_WORDS, ...MINE]))) return null
  // "pix 50 inter" é gasto pago pelo Inter; "pix de 200 pra minha poupança", não.
  if (!transfers && !moves && !mentions.some((m) => m.to)) return null
  const [one, two] = mentions
  if (one === undefined) return transfers ? { reason: 'transfer', fromId: null, toId: null } : null
  if (two === undefined) {
    if (one.from) return transfers ? { reason: 'transfer', fromId: one.id, toId: null } : null
    return { reason: 'transfer', fromId: null, toId: one.id }
  }
  // "pro itaú do inter" inverte; no resto, a primeira é de onde sai.
  const inverted = two.from && !one.from
  return {
    reason: 'transfer',
    fromId: inverted ? two.id : one.id,
    toId: inverted ? one.id : two.id,
  }
}

interface InstallmentFind {
  count: number
  /** "3x de 100": o valor lido é o da parcela. */
  perParcel: boolean
}

/** Acha e consome "em 3x", "3x de" e "3 vezes". Null = à vista. */
function takeInstallments(tokens: Token[]): InstallmentFind | null {
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const next = tokens[i + 1]
    if (token === undefined || token.used) continue
    const short = INSTALLMENTS.exec(token.norm)
    const long = short === null && /^\d{1,3}$/.test(token.raw) && next?.norm === 'vezes'
    if (short === null && !long) continue
    const count = Number(short?.[1] ?? token.raw)
    token.used = true
    if (long) next.used = true
    const after = tokens[long ? i + 2 : i + 1]
    const perParcel =
      after?.norm === 'de' && AMOUNT_TOKEN.test(tokens[long ? i + 3 : i + 2]?.raw ?? '')
    if (perParcel) after.used = true
    for (const t of tokens.slice(Math.max(0, i - 2), i)) {
      if (t.norm === 'em' || t.norm === 'parcelado' || t.norm === 'parcelei') t.used = true
    }
    return count > 1 ? { count: Math.min(count, MAX_INSTALLMENTS), perParcel } : null
  }
  return null
}

/**
 * O que sobrou vira a descrição, sem palavras de ligação nas pontas, sem o
 * verbo de abertura ("gastei 40 no açaí") e sem o meio de pagamento solto no
 * fim ("açaí 40 no débito"), que é jeito de falar, não nome do gasto.
 */
function describe(tokens: Token[]): string {
  // O valor no meio deixa duas ligações coladas: "pix de 50 pra bia" é "Pix pra bia".
  const rest = tokens
    .filter((t) => !t.used)
    .filter((t, i, list) => !FILLER_WORDS.has(t.norm) || !FILLER_WORDS.has(list[i + 1]?.norm ?? ''))
  const opens = (token: Token | undefined) =>
    token !== undefined &&
    (FILLER_WORDS.has(token.norm) || (ARTICLES.has(token.norm) && rest.length > 1))
  const trimStart = () => {
    while (opens(rest[0])) rest.shift()
  }
  const trimEnd = () => {
    while (rest.length > 0 && FILLER_WORDS.has(rest.at(-1)?.norm ?? '')) rest.pop()
  }
  trimStart()
  if (rest.length > 0 && OPENING_VERBS.has(rest[0]?.norm ?? '')) rest.shift()
  trimStart()
  trimEnd()
  // Só tira o meio de pagamento se sobrar descrição: em "pix 50 inter" o
  // "pix" é o nome do gasto, não um complemento.
  while (rest.length > 1 && PAYMENT_WORDS.has(rest.at(-1)?.norm ?? '')) {
    const kept = rest.slice(0, -1)
    while (kept.length > 0 && FILLER_WORDS.has(kept.at(-1)?.norm ?? '')) kept.pop()
    if (kept.length === 0) break
    rest.splice(kept.length)
  }
  const text = rest.map((t) => t.raw).join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Categoria pelo nome: a descrição inteira ou uma palavra dela igual ao nome. */
function categoryByName(
  description: string,
  kind: TransactionKind,
  categories: readonly PhraseCategory[],
): string | null {
  const usable = categories.filter((c) => c.archivedAt === null && c.kind === kind)
  const whole = normalizeText(description)
  const exact = usable.filter((c) => normalizeText(c.name) === whole)
  if (exact.length === 1) return exact[0]?.id ?? null
  const words = new Set(whole.split(' '))
  const byWord = usable.filter((c) => words.has(normalizeText(c.name)))
  return byWord.length === 1 ? (byWord[0]?.id ?? null) : null
}

/** Palavra da frase que é nome só de categoria de receita: "freela 800". */
function namesIncome(tokens: readonly Token[], categories: readonly PhraseCategory[]): boolean {
  const named = (kind: TransactionKind) =>
    new Set(
      categories
        .filter((c) => c.archivedAt === null && c.kind === kind)
        .map((c) => normalizeText(c.name)),
    )
  const income = named('income')
  const expense = named('expense')
  return tokens.some((t) => !t.used && income.has(t.norm) && !expense.has(t.norm))
}

export function parseEntryPhrase(text: string, ctx: PhraseContext): PhraseResult {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: false, reason: 'empty' }
  if (trimmed.length > PHRASE_MAX_LENGTH) return { ok: false, reason: 'too_long' }

  // "R$ 32" vira um token só ("R$32"), que o parseBRL entende.
  const tokens = tokenize(trimmed.replace(/r\$\s+(?=[+-]?\d)/gi, 'R$'))
  if (tokens.length === 0) return { ok: false, reason: 'empty' }

  // O que vem primeiro manda: "paguei 50 pra bia que me pagou o almoço" sai, não entra.
  const forMeAt = (i: number) =>
    tokens[i - 1]?.norm === 'me' && GIVEN_TO_ME.has(tokens[i]?.norm ?? '')
  const spentAt = tokens.findIndex((t) => OPENING_VERBS.has(t.norm))
  const earnedAt = tokens.findIndex(
    (t, i) =>
      INCOME_WORDS.has(t.norm) || GIVEN_BACK.has(t.norm) || INCOME_NOUNS.has(t.norm) || forMeAt(i),
  )
  const spends = spentAt >= 0 && (earnedAt < 0 || spentAt < earnedAt)
  let income = false
  for (const token of tokens) {
    if (!spends && INCOME_WORDS.has(token.norm)) {
      token.used = true
      income = true
    }
  }
  tokens.forEach((token, i) => {
    const me = tokens[i - 1]
    const forMe = forMeAt(i)
    if (spends || (!forMe && !GIVEN_BACK.has(token.norm))) return
    token.used = true
    if (forMe && me !== undefined) me.used = true
    income = true
  })
  if (!spends && !income) {
    income = tokens.some((t) => INCOME_NOUNS.has(t.norm)) || namesIncome(tokens, ctx.categories)
  }

  const installments = takeInstallments(tokens)
  const date = takeDate(tokens, ctx.today)
  if (!date.ok) return { ok: false, reason: date.reason }
  if (date.date < MIN_TRANSACTION_DATE) return { ok: false, reason: 'invalid_date' }

  const amount = takeAmount(tokens)
  const readCents = amount.ok
    ? amount.absoluteCents * (installments?.perParcel === true ? installments.count : 1)
    : null
  const cents = readCents !== null && readCents <= MAX_AMOUNT_CENTS ? readCents : null
  if (amount.ok && amount.plus) income = true
  const kind: TransactionKind = income ? 'income' : 'expense'

  const partialWith = (found: Partial<PhrasePartial>): PhrasePartial => ({
    kind,
    cents,
    occurredOn: date.date,
    description: '',
    accountId: null,
    toAccountId: null,
    categoryId: null,
    installments: installments?.count ?? 1,
    ...found,
  })

  const move = income ? null : moveOf(tokens, ctx)
  if (move !== null && cents !== null) {
    return {
      ok: false,
      reason: move.reason,
      partial: partialWith({
        kind: 'transfer',
        description: move.reason === 'card_payment' ? 'Pagamento de fatura' : '',
        accountId: move.fromId,
        toAccountId: move.toId,
        installments: 1,
      }),
    }
  }

  const categoryNames = new Set(
    ctx.categories.filter((c) => c.archivedAt === null).map((c) => normalizeText(c.name)),
  )
  const account = takeAccount(tokens, ctx.accounts, categoryNames)
  const description = describe(tokens)
  /** O que foi lido, para a tela abrir preenchida em vez de mandar escrever de novo. */
  const failWith = (reason: PhraseFailure): PhraseResult => {
    const amountCents = kind === 'expense' ? -(cents ?? 0) : (cents ?? 0)
    return {
      ok: false,
      reason,
      partial: partialWith({
        description: description.slice(0, DESCRIPTION_MAX_LENGTH),
        accountId: account.ok ? account.accountId : null,
        categoryId: cents === null ? null : categoryOf(description, kind, amountCents, ctx),
      }),
    }
  }
  if (installments !== null) return failWith('installments')
  if (date.date > ctx.today) return failWith('future_date')
  if (!amount.ok) return { ok: false, reason: amount.reason }
  if (cents === null) return { ok: false, reason: 'no_amount' }
  if (!account.ok) return failWith(account.reason)
  if (description === '') return { ok: false, reason: 'no_description' }
  if (description.length > DESCRIPTION_MAX_LENGTH) return { ok: false, reason: 'too_long' }

  const done = finishEntry(
    {
      kind,
      amountCents: kind === 'expense' ? -cents : cents,
      occurredOn: date.date,
      description,
      accountId: account.accountId,
    },
    ctx,
  )
  return done.ok ? done : failWith(done.reason)
}

/** A regra aprendida com as correções e, sem ela, o nome da categoria. */
function categoryOf(
  description: string,
  kind: TransactionKind,
  amountCents: Cents,
  ctx: PhraseContext,
): string | null {
  const ruleCategories = ctx.categories.map((c) => ({
    id: c.id,
    kind: c.kind,
    archivedAt: c.archivedAt,
  }))
  return (
    suggestCategory(description, amountCents, ctx.rules, ruleCategories) ??
    categoryByName(description, kind, ctx.categories)
  )
}

/** Conta de reserva e categoria: o fim comum do parser e da leitura da IA. */
function finishEntry(
  found: {
    kind: TransactionKind
    amountCents: Cents
    occurredOn: LocalDate
    description: string
    accountId: string | null
  },
  ctx: PhraseContext,
): PhraseResult {
  const fallback = ctx.accounts.some((a) => a.id === ctx.fallbackAccountId)
    ? ctx.fallbackAccountId
    : null
  const accountId = found.accountId ?? fallback
  if (accountId === null) return { ok: false, reason: 'needs_account' }

  const categoryId = categoryOf(found.description, found.kind, found.amountCents, ctx)

  return {
    ok: true,
    entry: {
      kind: found.kind,
      amountCents: found.amountCents,
      occurredOn: found.occurredOn,
      description: found.description,
      accountId,
      accountFromPhrase: found.accountId !== null,
      categoryId,
    },
  }
}

/**
 * A frase já separada em partes pela IA (ADR 0019). Só texto: nunca id nem
 * centavos. O valor, a data e a conta passam pelas mesmas regras do parser,
 * então a última palavra é sempre do core.
 */
export interface EntryParts {
  kind: TransactionKind
  /** "32", "32,50", "1.234,56". */
  amountText: string
  description: string
  /** Como a pessoa chamou a conta ("inter"); null = não citou. */
  accountHint: string | null
  /** "hoje", "ontem", "anteontem", "dia 5", "05/12" ou "05/12/2026"; null = hoje. */
  dateHint: string | null
}

export function resolveEntryParts(parts: EntryParts, ctx: PhraseContext): PhraseResult {
  const cents = parseBRL(parts.amountText.replace(/^r\$\s*/i, ''))
  if (cents === null || cents === 0) return { ok: false, reason: 'no_amount' }
  const absoluteCents = Math.abs(cents)
  if (absoluteCents > MAX_AMOUNT_CENTS) return { ok: false, reason: 'no_amount' }

  let occurredOn = ctx.today
  if (parts.dateHint !== null) {
    const tokens = tokenize(parts.dateHint)
    const date = takeDate(tokens, ctx.today)
    if (!date.ok || !tokens.some((t) => t.used)) return { ok: false, reason: 'invalid_date' }
    occurredOn = date.date
  }
  if (occurredOn > ctx.today) return { ok: false, reason: 'future_date' }
  if (occurredOn < MIN_TRANSACTION_DATE) return { ok: false, reason: 'invalid_date' }

  const words = parts.description
    .trim()
    .split(/\s+/)
    .filter((w) => w !== '')
  const text = words.join(' ')
  const description = text.charAt(0).toUpperCase() + text.slice(1)
  if (description === '') return { ok: false, reason: 'no_description' }
  if (description.length > DESCRIPTION_MAX_LENGTH) return { ok: false, reason: 'too_long' }

  let accountId: string | null = null
  if (parts.accountHint !== null) {
    const account = takeAccount(tokenize(parts.accountHint), ctx.accounts, new Set())
    if (!account.ok) return { ok: false, reason: account.reason }
    accountId = account.accountId
  }

  const amountCents = parts.kind === 'expense' ? -absoluteCents : absoluteCents
  return finishEntry({ kind: parts.kind, amountCents, occurredOn, description, accountId }, ctx)
}
