/**
 * Contas que voltam (ADR 0027): acha no histórico o que se repete todo mês
 * (assinatura, academia) e todo ano (IPVA, seguro, anuidade). Só por regras,
 * sem IA, sobre os lançamentos que a pessoa já tem.
 *
 * Uma série é o mesmo "quem" (a chave das regras de categoria, ADR 0014, que
 * ignora data, código e prefixo do banco), com valor parecido e intervalo
 * regular. Compra avulsa no mesmo lugar no meio da série desfaz a série: o
 * mercado da semana não é assinatura.
 */
import { normalizeText, operationWords, RULE_PATTERN_MIN_LENGTH } from '../import/normalize.ts'
import { addMonthsClamped } from '../card/cycle.ts'
import type { Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'

export const CADENCES = ['monthly', 'yearly'] as const
export type Cadence = (typeof CADENCES)[number]

/** Intervalo de uma série mensal, em dias (fevereiro e fim de semana cabem). */
export const MONTHLY_GAP = { min: 25, max: 35 } as const
/** Intervalo de uma série anual, em dias. */
export const YEARLY_GAP = { min: 330, max: 400 } as const
/** Ocorrências para a série mensal valer (a "nova" tem duas). */
export const MONTHLY_MIN_OCCURRENCES = 3
/** Diferença aceita entre as cobranças da série, em % da mediana. */
export const MONTHLY_TOLERANCE_PERCENT = 15
export const YEARLY_TOLERANCE_PERCENT = 30
/** Aumento que vale aviso: pelo menos 5% e pelo menos R$ 1,00. */
export const PRICE_CHANGE_MIN_PERCENT = 5
export const PRICE_CHANGE_MIN_CENTS = 100
/** Mensal sem cobrança há mais que o intervalo + isto: parou (cancelou). */
export const MONTHLY_GRACE_DAYS = 10
/** Intervalo abaixo disto na mesma chave: hábito (Uber, iFood), não conta. */
export const HABIT_GAP_DAYS = 20
/** Conta de consumo (luz, água): cobranças seguidas para valer com o valor mudando. */
export const VARIABLE_MIN_OCCURRENCES = 4
/** Ela varia, mas não pula: cada uma entre 40% e 250% da mediana. */
export const VARIABLE_RANGE_PERCENT = { min: 40, max: 250 } as const
/** Com palavra de conta de consumo, três bastam. */
const UTILITY_WORDS = new Set([
  'energia',
  'eletrica',
  'equatorial',
  'celpa',
  'enel',
  'cemig',
  'copel',
  'light',
  'cpfl',
  'agua',
  'saneamento',
  'cosanpa',
  'sabesp',
  'copasa',
  'sanepar',
  'gas',
  'condominio',
  'vivo',
  'claro',
  'tim',
])
/** Assinatura escondida entre compras na mesma loja: o valor é quase igual. */
const HIDDEN_TOLERANCE_PERCENT = 3
/** Pix e TED para pessoa: o valor quase não muda (aluguel, diarista). */
export const PERSON_TOLERANCE_PERCENT = 5
/**
 * Histórico que a tela lê: 26 meses, para achar duas cobranças anuais a um
 * ano de distância em qualquer ponto do ano. O vigia não precisa disso: a
 * conta anual confirmada guarda a âncora (ADR 0027).
 */
export const SERIES_LOOKBACK_DAYS = 790
/** Uma cobrança só com palavra de conta anual vale sugestão por este tempo. */
export const YEARLY_KEYWORD_DAYS = 400
/** Palavras de conta que vem uma vez por ano. */
const YEARLY_WORDS = new Set(['ipva', 'iptu', 'licenciamento', 'seguro', 'anuidade', 'matricula'])
/**
 * Prefixos de quem processou o pagamento, não de quem recebeu: "PG *NETFLIX"
 * e "NETFLIX.COM" são a mesma Netflix. Só valem aqui, para não mudar as
 * regras de categoria (ADR 0014) nem a Coruja.
 */
const ACQUIRER_WORDS = new Set([
  'pg',
  'mp',
  'paypal',
  'ifd',
  'ebanx',
  'dl',
  'pagseguro',
  'mercadopago',
  'sumup',
])
const SERIES_KEY_WORDS = 3

export interface SeriesRow {
  id: string
  accountId: string
  occurredOn: LocalDate
  /** Negativo = saída. */
  amountCents: Cents
  description: string
  transferId: string | null
  installmentGroupId: string | null
  /** A conta é cartão de crédito: "LOJA 02/10" é parcela, não data. */
  onCard: boolean
}

export interface SeriesCharge {
  id: string
  accountId: string
  occurredOn: LocalDate
  /** Positivo. */
  amountCents: Cents
}

export interface PriceChange {
  from: SeriesCharge
  to: SeriesCharge
}

export interface Series {
  /** A chave das regras ("netflix", "detran pa"): guardada em recurring_series. */
  seriesKey: string
  cadence: Cadence
  /** Da mais antiga à mais nova. */
  charges: SeriesCharge[]
  last: SeriesCharge
  /** Mediana das cobranças da série. */
  typicalCents: Cents
  /** Quando a próxima deve vir. */
  nextOn: LocalDate
  /** Só mensal: a última subiu em relação à anterior. */
  priceChange: PriceChange | null
  /** Mensal com só duas cobranças, a primeira recente: "foi um teste grátis?". */
  isNew: boolean
  /** Anual achada só pela palavra ("IPVA"), com uma cobrança: só sugestão. */
  fromKeyword: boolean
  /** Pix ou TED para pessoa: nunca vira "nova" nem anual. */
  toPerson: boolean
  /** O valor muda todo mês (luz, água): a próxima é estimada pela mediana. */
  variable: boolean
}

/**
 * A chave da série: o "quem" sem o prefixo da operação nem o do adquirente,
 * em até 3 palavras. null quando não sobra nada que identifique.
 */
export function seriesKeyOf(description: string): string | null {
  let words = operationWords(description)
  while (words.length > 0 && ACQUIRER_WORDS.has(words[0] ?? '')) words = words.slice(1)
  const key = words.slice(0, SERIES_KEY_WORDS).join(' ')
  return key.length >= RULE_PATTERN_MIN_LENGTH ? key : null
}

/** "LOJA X 02/10": a parcela 2 de 10 que veio sem o grupo de parcelas. */
export function looksLikeInstallment(description: string): boolean {
  for (const match of description.matchAll(/(?<!\d)(\d{1,2})\/(\d{1,2})(?![\d/])/g)) {
    const n = Number(match[1])
    const total = Number(match[2])
    if (n >= 1 && n <= total && total >= 2 && total <= 24) return true
  }
  return false
}

function isPersonTransfer(description: string): boolean {
  return /^(pix|ted|doc|transferencia|transf)\b/.test(normalizeText(description))
}

function hasYearlyWord(description: string): boolean {
  return normalizeText(description)
    .split(' ')
    .some((w) => YEARLY_WORDS.has(w))
}

function dayNumber(date: LocalDate): number {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

function gap(a: SeriesCharge, b: SeriesCharge): number {
  return dayNumber(b.occurredOn) - dayNumber(a.occurredOn)
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0
  // Inteiro: a média dos dois do meio, arredondada para baixo.
  return Math.floor(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2)
}

function within(charges: readonly SeriesCharge[], percent: number): boolean {
  const mid = median(charges.map((c) => c.amountCents))
  return charges.every((c) => Math.abs(c.amountCents - mid) * 100 <= mid * percent)
}

/** "Assinatura nova?" só com o mesmo valor (até 1%): duas idas ao mesmo restaurante não são. */
const NEW_SERIES_TOLERANCE_PERCENT = 1

/**
 * Trechos de preço da cadeia: uma cobrança que muda mais que a tolerância em
 * relação à anterior abre um trecho novo (o aumento da Netflix é um degrau).
 */
function priceSegments(chain: readonly SeriesCharge[], percent: number): SeriesCharge[][] {
  const segments: SeriesCharge[][] = []
  let previous: SeriesCharge | undefined
  for (const charge of chain) {
    const current = segments.at(-1)
    if (
      current === undefined ||
      previous === undefined ||
      Math.abs(charge.amountCents - previous.amountCents) * 100 > previous.amountCents * percent
    ) {
      segments.push([charge])
    } else {
      current.push(charge)
    }
    previous = charge
  }
  return segments
}

/**
 * Série de preço estável com degraus: algum trecho tem 2 cobranças ou mais, e
 * os do meio também. O primeiro pode ter uma só (o mês promocional) e o
 * último também (o aumento que acabou de chegar). Valor que pula todo mês
 * (posto, mercado) não fecha trecho nenhum.
 */
function stableWithSteps(chain: readonly SeriesCharge[], percent: number): boolean {
  const segments = priceSegments(chain, percent)
  return (
    segments.some((segment) => segment.length >= 2) &&
    segments.slice(1, -1).every((segment) => segment.length >= 2)
  )
}

/**
 * A cadeia mensal que termina na cobrança mais nova: cada uma 25 a 35 dias
 * depois da anterior. Uma cobrança a mais logo antes da última (menos de 20
 * dias) é hábito, não série; mais para trás, só encerra a cadeia (uma
 * duplicata antiga não esconde a assinatura).
 */
function monthlyChain(charges: readonly SeriesCharge[]): SeriesCharge[] {
  const chain: SeriesCharge[] = []
  for (let i = charges.length - 1; i >= 0; i--) {
    const current = charges[i]
    if (current === undefined) break
    const next = chain[0]
    if (next === undefined) {
      chain.unshift(current)
      continue
    }
    const days = gap(current, next)
    if (days < HABIT_GAP_DAYS && chain.length === 1) return [] // hábito: não é série
    if (days < MONTHLY_GAP.min || days > MONTHLY_GAP.max) break
    chain.unshift(current)
  }
  return chain
}

function priceChangeOf(chain: readonly SeriesCharge[]): PriceChange | null {
  const to = chain.at(-1)
  const from = chain.at(-2)
  if (to === undefined || from === undefined) return null
  const diff = to.amountCents - from.amountCents
  if (diff < PRICE_CHANGE_MIN_CENTS) return null
  if (diff * 100 < from.amountCents * PRICE_CHANGE_MIN_PERCENT) return null
  return { from, to }
}

/** Uma cobrança por mês, com o valor mudando sem pular: luz, água, condomínio. */
function variableBill(chain: readonly SeriesCharge[], key: string, toPerson: boolean): boolean {
  if (toPerson) return false
  const utility = key.split(' ').some((w) => UTILITY_WORDS.has(w))
  if (chain.length < (utility ? MONTHLY_MIN_OCCURRENCES : VARIABLE_MIN_OCCURRENCES)) return false
  const mid = median(chain.map((c) => c.amountCents))
  return chain.every(
    (c) =>
      c.amountCents * 100 >= mid * VARIABLE_RANGE_PERCENT.min &&
      c.amountCents * 100 <= mid * VARIABLE_RANGE_PERCENT.max,
  )
}

/**
 * A assinatura escondida entre compras avulsas na mesma loja: olha só as
 * cobranças de valor quase igual ao de uma das últimas. Aqui valem três
 * seguidas, para duas compras parecidas não virarem conta.
 */
function hiddenChain(charges: readonly SeriesCharge[], today: LocalDate): SeriesCharge[] {
  const recent = addDays(today, -(MONTHLY_GAP.max + MONTHLY_GRACE_DAYS))
  for (const seed of charges.filter((c) => c.occurredOn >= recent).reverse()) {
    const alike = charges.filter(
      (c) =>
        Math.abs(c.amountCents - seed.amountCents) * 100 <=
        seed.amountCents * HIDDEN_TOLERANCE_PERCENT,
    )
    const chain = monthlyChain(alike)
    if (chain.length >= MONTHLY_MIN_OCCURRENCES) return chain
  }
  return []
}

interface Group {
  key: string
  charges: SeriesCharge[]
  toPerson: boolean
  yearlyWord: boolean
}

/** A cadeia que vale como conta do mês, ou null. */
function monthlyBill(
  { key, charges, toPerson }: Group,
  today: LocalDate,
): { chain: SeriesCharge[]; isNew: boolean; variable: boolean } | null {
  const chain = monthlyChain(charges)
  // O aumento não desfaz a série: ele abre um trecho de preço novo.
  const tolerance = toPerson ? PERSON_TOLERANCE_PERCENT : MONTHLY_TOLERANCE_PERCENT
  const isNew =
    !toPerson &&
    chain.length === 2 &&
    charges.length === 2 &&
    priceSegments(chain, NEW_SERIES_TOLERANCE_PERCENT).length === 1
  if (isNew) return { chain, isNew, variable: false }
  if (chain.length >= MONTHLY_MIN_OCCURRENCES && stableWithSteps(chain, tolerance)) {
    return { chain, isNew, variable: false }
  }
  const hidden = toPerson ? [] : hiddenChain(charges, today)
  if (hidden.length > 0) return { chain: hidden, isNew: false, variable: false }
  return variableBill(chain, key, toPerson) ? { chain, isNew: false, variable: true } : null
}

function monthlySeries(group: Group, today: LocalDate): Series | null {
  const { key, toPerson } = group
  const bill = monthlyBill(group, today)
  const last = bill?.chain.at(-1)
  if (bill === null || last === undefined) return null
  const { chain, isNew, variable } = bill
  const nextOn = addMonthsClamped(last.occurredOn, 1)
  if (dayNumber(today) > dayNumber(nextOn) + MONTHLY_GRACE_DAYS) return null
  return {
    seriesKey: key,
    cadence: 'monthly',
    charges: chain,
    last,
    typicalCents: median(chain.map((c) => c.amountCents)),
    nextOn,
    // Conta de consumo sobe e desce todo mês: não é aumento de preço.
    priceChange: variable ? null : priceChangeOf(chain),
    isNew,
    fromKeyword: false,
    toPerson,
    variable,
  }
}

function yearlySeries(
  { key, charges, toPerson, yearlyWord }: Group,
  today: LocalDate,
): Series | null {
  if (toPerson) return null
  const last = charges.at(-1)
  if (last === undefined) return null
  const nextOn = addMonthsClamped(last.occurredOn, 12)
  if (nextOn < today) return null
  const previous = charges.at(-2)
  if (previous === undefined) {
    if (!yearlyWord || last.occurredOn < addDays(today, -YEARLY_KEYWORD_DAYS)) return null
    return {
      seriesKey: key,
      cadence: 'yearly',
      charges: [last],
      last,
      typicalCents: last.amountCents,
      nextOn,
      priceChange: null,
      isNew: false,
      fromKeyword: true,
      toPerson: false,
      variable: false,
    }
  }
  const days = gap(previous, last)
  if (days < YEARLY_GAP.min || days > YEARLY_GAP.max) return null
  const pair = [previous, last]
  if (!within(pair, YEARLY_TOLERANCE_PERCENT)) return null
  return {
    seriesKey: key,
    cadence: 'yearly',
    charges: pair,
    last,
    typicalCents: last.amountCents,
    nextOn,
    priceChange: null,
    isNew: false,
    fromKeyword: false,
    toPerson: false,
    variable: false,
  }
}

/**
 * As séries de hoje, das mensais para as anuais, e por chave. `rows` deve
 * cobrir pelo menos SERIES_LOOKBACK_DAYS antes de hoje.
 */
export function detectSeries(rows: readonly SeriesRow[], today: LocalDate): Series[] {
  const from = addDays(today, -SERIES_LOOKBACK_DAYS)
  const groups = new Map<string, Group>()
  // O extrato repete as mesmas descrições: normaliza cada texto uma vez só.
  interface Text {
    key: string | null
    installment: boolean
    toPerson: boolean
    yearlyWord: boolean
  }
  const texts = new Map<string, Text>()
  const textOf = (description: string): Text => {
    let text = texts.get(description)
    if (text === undefined) {
      const key = seriesKeyOf(description)
      text = {
        key,
        installment: looksLikeInstallment(description),
        toPerson: key !== null && isPersonTransfer(description),
        yearlyWord: key !== null && hasYearlyWord(description),
      }
      texts.set(description, text)
    }
    return text
  }
  for (const row of rows) {
    if (row.amountCents >= 0 || row.transferId !== null || row.installmentGroupId !== null) continue
    if (row.occurredOn < from || row.occurredOn > today) continue
    const { key, installment, toPerson, yearlyWord } = textOf(row.description)
    if (row.onCard && installment) continue
    if (key === null) continue
    const charge = {
      id: row.id,
      accountId: row.accountId,
      occurredOn: row.occurredOn,
      amountCents: -row.amountCents,
    }
    const group = groups.get(key)
    if (group === undefined) {
      groups.set(key, { key, charges: [charge], toPerson, yearlyWord })
    } else {
      group.charges.push(charge)
      group.toPerson ||= toPerson
      group.yearlyWord ||= yearlyWord
    }
  }

  const found: Series[] = []
  for (const group of groups.values()) {
    group.charges.sort(
      (a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id),
    )
    const series = monthlySeries(group, today) ?? yearlySeries(group, today)
    if (series !== null) found.push(series)
  }
  return found.sort(
    (a, b) =>
      CADENCES.indexOf(a.cadence) - CADENCES.indexOf(b.cadence) ||
      a.seriesKey.localeCompare(b.seriesKey),
  )
}

/**
 * O próximo vencimento de uma conta do ano a partir da âncora (a última
 * cobrança): âncora mais 1, 2... anos, o primeiro a partir de hoje.
 */
export function nextYearlyDue(anchorOn: LocalDate, today: LocalDate): LocalDate {
  let years = 1
  let due = addMonthsClamped(anchorOn, 12)
  while (due < today && years < 100) {
    years += 1
    due = addMonthsClamped(anchorOn, 12 * years)
  }
  return due
}

/**
 * Quanto guardar por mês para a conta chegar coberta: o valor dividido pelas
 * viradas de mês até o vencimento (pelo menos 1), arredondado para cima.
 */
export function monthlyReserve(
  amountCents: Cents,
  dueOn: LocalDate,
  today: LocalDate,
): { months: number; monthlyCents: Cents } {
  const [ty = 0, tm = 1] = today.split('-').map(Number)
  const [ny = 0, nm = 1] = dueOn.split('-').map(Number)
  const months = Math.max(1, (ny - ty) * 12 + (nm - tm))
  return { months, monthlyCents: Math.ceil(amountCents / months) }
}

/** Quanto guardar por mês para a anual achada chegar coberta. */
export function yearlyReserve(
  series: Series,
  today: LocalDate,
): { months: number; monthlyCents: Cents } {
  return monthlyReserve(series.typicalCents, series.nextOn, today)
}
