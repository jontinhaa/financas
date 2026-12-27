/**
 * O que todas as funções dos painéis derivam da entrada: os fluxos de gasto
 * e receita (ADR 0016), as categorias-raiz, as contas de cartão. É calculado
 * uma vez por entrada e guardado num WeakMap, porque a tela chama dezenas de
 * funções sobre o mesmo histórico inteiro.
 *
 * Interno ao insights: não sai pelo índice.
 */
import type { CardCycle } from '../card/cycle.ts'
import { withoutPartial } from '../dashboard/history.ts'
import { toFlows, type Flow, type ReimbursementLink } from '../dashboard/flows.ts'
import { ruleKeyOf } from '../import/normalize.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import { seriesKeyOf } from '../recurring/series.ts'
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { sumCents, type Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'
import type { InsightAccount, InsightRow, InsightsInput } from './input.ts'
import { inPeriod, weekdayOf, type Period } from './period.ts'

/** Um fluxo com o lançamento de onde veio (para descrição, id e parcela). */
export interface InsightFlow extends Flow {
  row: InsightRow
  /** Categoria de primeiro nível; null = sem categoria. */
  rootId: string | null
  onCard: boolean
}

export interface InsightContext {
  /** Fluxos de todo o histórico, por data (o mais antigo primeiro) e id. */
  flows: readonly InsightFlow[]
  expenses: readonly InsightFlow[]
  incomes: readonly InsightFlow[]
  /** Categoria → categoria de primeiro nível. */
  rootOf: ReadonlyMap<string, string>
  /** Categoria → pai (null na raiz), como categoryComparison espera. */
  parents: ReadonlyMap<string, string | null>
  accountsById: ReadonlyMap<string, InsightAccount>
  cardIds: ReadonlySet<string>
  /** Gastos de cada mês "AAAA-MM", em ordem. */
  expensesByMonth: ReadonlyMap<YearMonth, readonly InsightFlow[]>
  incomesByMonth: ReadonlyMap<YearMonth, readonly InsightFlow[]>
}

function byMonth(list: readonly InsightFlow[]): Map<YearMonth, InsightFlow[]> {
  const months = new Map<YearMonth, InsightFlow[]>()
  for (const flow of list) {
    const month = flow.occurredOn.slice(0, 7)
    const bucket = months.get(month)
    if (bucket === undefined) months.set(month, [flow])
    else bucket.push(flow)
  }
  return months
}

/**
 * Ordem de texto por código, sem as regras de idioma do localeCompare: datas
 * ISO e ids comparam certo assim, e é bem mais rápido em 20 mil linhas.
 */
export function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

const cache = new WeakMap<InsightsInput, InsightContext>()

function linksByRow(links: readonly ReimbursementLink[]): Map<string, ReimbursementLink[]> {
  const byRow = new Map<string, ReimbursementLink[]>()
  const add = (id: string, link: ReimbursementLink) => {
    const list = byRow.get(id)
    if (list === undefined) byRow.set(id, [link])
    else if (!list.includes(link)) list.push(link)
  }
  for (const link of links) {
    add(link.expenseTransactionId, link)
    if (link.settledTransactionId !== null) add(link.settledTransactionId, link)
  }
  return byRow
}

function rootsOf(input: InsightsInput): Map<string, string> {
  const parentOf = new Map(input.categories.map((c) => [c.id, c.parentId]))
  const roots = new Map<string, string>()
  for (const category of input.categories) {
    let current = category.id
    const seen = new Set<string>()
    for (;;) {
      const parent = parentOf.get(current) ?? null
      if (parent === null || seen.has(parent) || !parentOf.has(parent)) break
      seen.add(current)
      current = parent
    }
    roots.set(category.id, current)
  }
  return roots
}

export function contextOf(input: InsightsInput): InsightContext {
  const cached = cache.get(input)
  if (cached !== undefined) return cached

  const kinds = new Map<string, TransactionKind>(input.categories.map((c) => [c.id, c.kind]))
  const rootOf = rootsOf(input)
  const accountsById = new Map(input.accounts.map((a) => [a.id, a]))
  const cardIds = new Set(input.accounts.filter((a) => a.kind === 'credit_card').map((a) => a.id))
  const links = linksByRow(input.reimbursements)

  const flows: InsightFlow[] = []
  const push = (flow: Flow, row: InsightRow) =>
    flows.push({
      ...flow,
      row,
      rootId: flow.categoryId === null ? null : (rootOf.get(flow.categoryId) ?? flow.categoryId),
      onCard: cardIds.has(flow.accountId),
    })
  // As regras são as do toFlows (ADR 0016), sem reescrever nenhuma. Lançamento
  // com reembolso vai sozinho, com só os reembolsos dele; o resto vai num
  // lote só, que sai na mesma ordem: sem transferência e sem valor zero, o
  // toFlows devolve exatamente um fluxo por lançamento.
  const plain: InsightRow[] = []
  for (const row of input.rows) {
    if (row.transferId !== null || row.amountCents === 0) continue
    const own = links.get(row.id)
    if (own === undefined) {
      plain.push(row)
      continue
    }
    for (const flow of toFlows([row], kinds, own)) push(flow, row)
  }
  const batch = toFlows(plain, kinds)
  if (batch.length !== plain.length) throw new Error('toFlows mudou: um fluxo por lançamento')
  batch.forEach((flow, i) => {
    const row = plain[i]
    if (row !== undefined) push(flow, row)
  })
  flows.sort((a, b) => byText(a.occurredOn, b.occurredOn) || byText(a.row.id, b.row.id))

  const parents = new Map<string, string | null>(
    input.categories.map((c) => {
      const root = rootOf.get(c.id) ?? c.id
      return [c.id, root === c.id ? null : root]
    }),
  )
  const expenses = flows.filter((f) => f.kind === 'expense')
  const incomes = flows.filter((f) => f.kind === 'income')
  const context: InsightContext = {
    flows,
    expenses,
    incomes,
    expensesByMonth: byMonth(expenses),
    incomesByMonth: byMonth(incomes),
    rootOf,
    parents,
    accountsById,
    cardIds,
  }
  cache.set(input, context)
  return context
}

/** Os fluxos de um mês, já separados (sem varrer o histórico). */
export function inMonth(
  buckets: ReadonlyMap<YearMonth, readonly InsightFlow[]>,
  month: YearMonth,
): readonly InsightFlow[] {
  return buckets.get(month) ?? []
}

/**
 * Uma função de texto com memória pela própria descrição: o extrato repete
 * as mesmas descrições milhares de vezes, e normalizar texto é a parte cara.
 */
export function memoText<T>(fn: (text: string) => T): (text: string) => T {
  const seen = new Map<string, T>()
  return (text) => {
    if (seen.has(text)) return seen.get(text) as T
    const value = fn(text)
    if (seen.size > 50_000) seen.clear()
    seen.set(text, value)
    return value
  }
}

const ruleKeyOfText = memoText(ruleKeyOf)
const seriesKeyOfText = memoText(seriesKeyOf)

/** ruleKeyOf da descrição do lançamento, com memória. */
export function ruleKeyOfRow(row: InsightRow): string | null {
  return ruleKeyOfText(row.description)
}

/** seriesKeyOf da descrição do lançamento, com memória. */
export function seriesKeyOfRow(row: InsightRow): string | null {
  return seriesKeyOfText(row.description)
}

const weekdays = new Map<LocalDate, number>()

/** Dia da semana (0 = domingo) com memória: a mesma data aparece muitas vezes. */
export function weekdayOfDate(date: LocalDate): number {
  let day = weekdays.get(date)
  if (day === undefined) {
    day = weekdayOf(date)
    if (weekdays.size > 50_000) weekdays.clear()
    weekdays.set(date, day)
  }
  return day
}

export function within<T extends { occurredOn: LocalDate }>(
  list: readonly T[],
  period: Period,
): T[] {
  return list.filter((item) => inPeriod(item.occurredOn, period))
}

export function total(list: readonly { cents: Cents }[]): Cents {
  return sumCents(list.map((f) => f.cents))
}

/** Gasto por chave, na ordem em que as chaves aparecem. */
export function sumByKey<K, T extends { cents: Cents }>(
  list: readonly T[],
  key: (item: T) => K,
): Map<K, Cents> {
  const values = new Map<K, Cents[]>()
  for (const item of list) {
    const k = key(item)
    const bucket = values.get(k)
    if (bucket === undefined) values.set(k, [item.cents])
    else bucket.push(item.cents)
  }
  return new Map([...values].map(([k, v]) => [k, sumCents(v)]))
}

/** Primeiro e último dia do mês, sem sair do período. */
export function monthsIn(period: Period): YearMonth[] {
  const months: YearMonth[] = []
  const last = monthOf(period.to)
  for (let month = monthOf(period.from); month <= last; month = shiftMonth(month, 1)) {
    months.push(month)
  }
  return months
}

export function monthPeriod(month: YearMonth): Period {
  const next = `${shiftMonth(month, 1)}-01`
  return { from: `${month}-01`, to: addDays(next, -1) }
}

/** Dias corridos de `from` até `to` (do dia para ele mesmo = 0). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Média em centavos inteiros, arredondada para o mais próximo. */
export function divideCents(cents: Cents, by: number): Cents {
  if (by <= 0) return 0
  const value = Math.round(cents / by)
  return value === 0 ? 0 : value
}

export function cycleOf(account: InsightAccount): CardCycle | null {
  return account.card === null
    ? null
    : { closingDay: account.card.closingDay, dueDay: account.card.dueDay }
}

/** Os meses fechados com atividade: do mês do primeiro lançamento até o mês passado. */
export function closedMonths(input: InsightsInput): YearMonth[] {
  if (input.firstActivity === null) return []
  const current = monthOf(input.today)
  const months: YearMonth[] = []
  for (let m = monthOf(input.firstActivity); m < current; m = shiftMonth(m, 1)) months.push(m)
  return withoutPartial(months, input.firstActivity)
}
