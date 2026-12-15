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
 * - data: "hoje" (padrão), "ontem", "anteontem", "dia 5", "05/12", "05/12/2026";
 * - receita: "recebi ..." ou valor com "+";
 * - categoria: a regra aprendida com as correções e, sem ela, uma palavra igual
 *   ao nome de uma categoria ("mercado 120").
 */
import {
  DESCRIPTION_MAX_LENGTH,
  MAX_AMOUNT_CENTS,
  MIN_TRANSACTION_DATE,
} from '../ledger/transaction.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import { parseBRL, type Cents } from '../money.ts'
import { addDays, isLocalDate, type LocalDate } from '../time.ts'
import { normalizeText } from '../import/normalize.ts'
import { suggestCategory, type CategoryRule } from '../import/rules.ts'

/** Frase mais longa que o parser aceita (a mensagem inteira). */
export const PHRASE_MAX_LENGTH = 300

export interface PhraseAccount {
  id: string
  name: string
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

export type PhraseResult = { ok: true; entry: ParsedEntry } | { ok: false; reason: PhraseFailure }

interface Token {
  /** Como a pessoa digitou (vai para a descrição). */
  raw: string
  /** Normalizado para comparar ("Itaú," → "itau"). */
  norm: string
  used: boolean
}

/** Palavras que marcam receita. Saem da descrição. */
const INCOME_WORDS = new Set(['recebi', 'recebido', 'recebida'])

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
const FILLER_WORDS = new Set(['de', 'do', 'da', 'no', 'na', 'em', 'com', 'pra', 'para'])

/** "32 reais", "50 conto": a unidade depois do valor sai da descrição. */
const CURRENCY_WORDS = new Set(['real', 'reais', 'conto', 'contos'])

/** Verbos que abrem a frase falada ("gastei 40 no açaí"). Saem da descrição. */
const OPENING_VERBS = new Set(['gastei', 'paguei', 'comprei'])

/** Meio de pagamento solto no fim ("no débito", "no pix"). Sai da descrição. */
const PAYMENT_WORDS = new Set(['debito', 'credito', 'pix', 'cartao', 'dinheiro'])

const INSTALLMENTS = /^(\d{1,3})x$/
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

/**
 * Acha e consome a conta. Duas contas diferentes na mesma frase ("almoço 32
 * inter nubank") são ambíguas: o bot pergunta em vez de escolher a primeira.
 */
function takeAccount(
  tokens: Token[],
  accounts: readonly PhraseAccount[],
  categoryNames: ReadonlySet<string>,
): AccountFind {
  const found = findAccount(tokens, accounts, categoryNames)
  if (found === null) return { ok: true, accountId: null }
  const [account, ...others] = found.matches
  if (account === undefined || others.length > 0) return { ok: false, reason: 'ambiguous_account' }
  for (const t of found.window) t.used = true

  const another = findAccount(tokens, accounts, categoryNames)
  if (another?.matches.some((a) => a.id !== account.id) === true) {
    return { ok: false, reason: 'ambiguous_account' }
  }
  return { ok: true, accountId: account.id }
}

/**
 * O que sobrou vira a descrição, sem palavras de ligação nas pontas, sem o
 * verbo de abertura ("gastei 40 no açaí") e sem o meio de pagamento solto no
 * fim ("açaí 40 no débito"), que é jeito de falar, não nome do gasto.
 */
function describe(tokens: Token[]): string {
  const rest = tokens.filter((t) => !t.used)
  const trimStart = () => {
    while (rest.length > 0 && FILLER_WORDS.has(rest[0]?.norm ?? '')) rest.shift()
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

export function parseEntryPhrase(text: string, ctx: PhraseContext): PhraseResult {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: false, reason: 'empty' }
  if (trimmed.length > PHRASE_MAX_LENGTH) return { ok: false, reason: 'too_long' }

  // "R$ 32" vira um token só ("R$32"), que o parseBRL entende.
  const tokens = tokenize(trimmed.replace(/r\$\s+(?=[+-]?\d)/gi, 'R$'))
  if (tokens.length === 0) return { ok: false, reason: 'empty' }
  if (tokens.some((t) => INSTALLMENTS.test(t.norm))) return { ok: false, reason: 'installments' }

  let income = false
  for (const token of tokens) {
    if (INCOME_WORDS.has(token.norm)) {
      token.used = true
      income = true
    }
  }

  const date = takeDate(tokens, ctx.today)
  if (!date.ok) return { ok: false, reason: date.reason }
  if (date.date > ctx.today) return { ok: false, reason: 'future_date' }
  if (date.date < MIN_TRANSACTION_DATE) return { ok: false, reason: 'invalid_date' }

  const amount = takeAmount(tokens)
  if (!amount.ok) return { ok: false, reason: amount.reason }
  if (amount.absoluteCents > MAX_AMOUNT_CENTS) return { ok: false, reason: 'no_amount' }
  const kind: TransactionKind = income || amount.plus ? 'income' : 'expense'
  const amountCents = kind === 'expense' ? -amount.absoluteCents : amount.absoluteCents

  const categoryNames = new Set(
    ctx.categories.filter((c) => c.archivedAt === null).map((c) => normalizeText(c.name)),
  )
  const account = takeAccount(tokens, ctx.accounts, categoryNames)
  if (!account.ok) return { ok: false, reason: account.reason }

  const description = describe(tokens)
  if (description === '') return { ok: false, reason: 'no_description' }
  if (description.length > DESCRIPTION_MAX_LENGTH) return { ok: false, reason: 'too_long' }

  return finishEntry(
    { kind, amountCents, occurredOn: date.date, description, accountId: account.accountId },
    ctx,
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

  const ruleCategories = ctx.categories.map((c) => ({
    id: c.id,
    kind: c.kind,
    archivedAt: c.archivedAt,
  }))
  const categoryId =
    suggestCategory(found.description, found.amountCents, ctx.rules, ruleCategories) ??
    categoryByName(found.description, found.kind, ctx.categories)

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
