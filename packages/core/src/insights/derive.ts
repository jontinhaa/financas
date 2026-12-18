/**
 * Peças que várias funções dos painéis usam: fixo ou variável, lugares,
 * juros, salários, sequências, cartões e conquistas. Interno ao insights.
 * Os tipos de saída vêm do contrato (panels.ts), só como tipo.
 */
import { type CardStatementInput } from '../card/statement.ts'
import { statementOf, statementPeriod, type CardCycle } from '../card/cycle.ts'
import { historyMonths } from '../dashboard/history.ts'
import { averageCents } from '../dashboard/flows.ts'
import { normalizeText } from '../import/normalize.ts'
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { sumCents, type Cents } from '../money.ts'
import { feeKind as feeKindOf, feeRefundKind as feeRefundKindOf } from '../recurring/fees.ts'
import {
  PRICE_CHANGE_MIN_CENTS,
  PRICE_CHANGE_MIN_PERCENT,
  type SeriesCharge,
} from '../recurring/series.ts'
import { addDays, type LocalDate } from '../time.ts'
import { addMonthsClamped } from '../card/cycle.ts'
import {
  closedMonths,
  contextOf,
  cycleOf,
  daysBetween,
  inMonth,
  monthPeriod,
  memoText,
  ruleKeyOfRow,
  seriesKeyOfRow,
  weekdayOfDate,
  total,
  within,
  type InsightFlow,
} from './context.ts'
import {
  categoryIdsByName,
  INSIGHT_DEFAULTS,
  type InsightAccount,
  type InsightRow,
  type InsightsInput,
} from './input.ts'
import type { AchievementId, DayAmount, NotableTransaction, PlaceStat, Weekday } from './panels.ts'
import type { Period } from './period.ts'

/** Até 6 fatias; com mais categorias, 5 fatias e "outras". */

/** feeKind e feeRefundKind com memória pela descrição. */
export const feeKind = memoText(feeKindOf)
export const feeRefundKind = memoText(feeRefundKindOf)

export const MAX_SLICES = 6
export const TOP_SMALL_PLACES = 5
export const HEAT_QUARTERS = [0.25, 0.5, 0.75] as const
export const WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6]
/** "Recente" = batido hoje ou nos 6 dias antes (7 dias ao todo). */
export const RECENT_DAYS = 7
const STREAK_TARGET = 7
const YEAR_DAYS = 365

export const averageOf = averageCents

/**
 * Percentuais em décimos que somam exatamente 1000 (maiores restos): a pizza
 * nunca mostra 99,9% nem 100,1%. Total zero ou negativo dá zeros.
 */
export function shareTenths(parts: readonly Cents[], totalCents: Cents): number[] {
  if (totalCents <= 0) return parts.map(() => 0)
  const exact = parts.map((cents) => (cents * 1000) / totalCents)
  const floors = exact.map((value) => Math.floor(value))
  let left = 1000 - floors.reduce((acc, v) => acc + v, 0)
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index)
  for (const { index } of order) {
    if (left <= 0) break
    floors[index] = (floors[index] ?? 0) + 1
    left -= 1
  }
  return floors.map((v) => (v === 0 ? 0 : v))
}

// ---------------------------------------------------------------------------
// Fixo, gastinho, lugar, juros
// ---------------------------------------------------------------------------

/**
 * Fixo (plano, seção 5): a descrição cai numa conta que volta confirmada
 * (ADR 0027) ou a categoria é Assinaturas (ou filha dela). Devolve a chave
 * do item fixo, ou null quando é variável.
 */
export function fixedTest(input: InsightsInput): (flow: InsightFlow) => string | null {
  const confirmed = new Set(
    input.recurring.filter((d) => d.status === 'confirmed').map((d) => d.seriesKey),
  )
  const subscriptions = new Set(
    categoryIdsByName(input.categories, INSIGHT_DEFAULTS.subscriptionsCategoryName),
  )
  return (flow) => {
    const key = seriesKeyOfRow(flow.row)
    if (key !== null && confirmed.has(key)) return key
    const inSubscriptions =
      (flow.categoryId !== null && subscriptions.has(flow.categoryId)) ||
      (flow.rootId !== null && subscriptions.has(flow.rootId))
    if (!inSubscriptions) return null
    return key ?? normalizeText(flow.row.description)
  }
}

export function isSmall(input: InsightsInput): (flow: InsightFlow) => boolean {
  const max = input.settings.smallExpenseMaxCents
  return (flow) => flow.cents > 0 && flow.cents <= max
}

/** Lugares pela chave de regra; só compras (estorno não é visita). */
export function placesOf(flows: readonly InsightFlow[]): PlaceStat[] {
  const places = new Map<
    string,
    { label: string; count: number; cents: Cents[]; firstOn: LocalDate; lastOn: LocalDate }
  >()
  for (const flow of flows) {
    if (flow.cents <= 0) continue
    const key = ruleKeyOfRow(flow.row)
    if (key === null) continue
    const place = places.get(key)
    if (place === undefined) {
      places.set(key, {
        label: flow.row.description,
        count: 1,
        cents: [flow.cents],
        firstOn: flow.occurredOn,
        lastOn: flow.occurredOn,
      })
      continue
    }
    place.count += 1
    place.cents.push(flow.cents)
    // Os fluxos vêm em ordem de data: o último visto é o mais recente.
    place.label = flow.row.description
    place.lastOn = flow.occurredOn
  }
  return [...places]
    .map(([key, p]) => ({
      key,
      label: p.label,
      count: p.count,
      totalCents: sumCents(p.cents),
      firstOn: p.firstOn,
      lastOn: p.lastOn,
    }))
    .sort((a, b) => b.count - a.count || b.totalCents - a.totalCents || a.key.localeCompare(b.key))
}

/**
 * Juros e tarifas: gasto na categoria de juros dos ajustes (estorno nela
 * desconta), ou cobrança que recurring/fees.ts reconhece pela descrição, ou o
 * estorno dela.
 */
export function feeFlows(input: InsightsInput): InsightFlow[] {
  const feeIds = new Set(input.settings.feeCategoryIds)
  return contextOf(input).expenses.filter((f) => {
    const inCategory =
      (f.categoryId !== null && feeIds.has(f.categoryId)) ||
      (f.rootId !== null && feeIds.has(f.rootId))
    if (inCategory) return true
    if (f.cents > 0) return feeKind(f.row.description) !== null
    return feeRefundKind(f.row.description) !== null
  })
}

/** Um hábito (categoria ou lugar), também usado em "primeira e última". */
export function habitTest(
  input: InsightsInput,
  habit: { kind: 'category'; categoryId: string } | { kind: 'place'; key: string },
): (flow: InsightFlow) => boolean {
  if (habit.kind === 'place') return (f) => ruleKeyOfRow(f.row) === habit.key
  const { rootOf } = contextOf(input)
  const isRoot = (rootOf.get(habit.categoryId) ?? habit.categoryId) === habit.categoryId
  return (f) => f.categoryId === habit.categoryId || (isRoot && f.rootId === habit.categoryId)
}

// ---------------------------------------------------------------------------
// Maior gasto, dias da semana, recorde
// ---------------------------------------------------------------------------

/** O maior gasto; empate fica com o mais antigo (os fluxos vêm em ordem). */
export function biggestOf(flows: readonly InsightFlow[]): NotableTransaction | null {
  let best: InsightFlow | null = null
  for (const flow of flows)
    if (flow.cents > 0 && (best === null || flow.cents > best.cents)) best = flow
  if (best === null) return null
  return {
    transactionId: best.row.id,
    accountId: best.accountId,
    categoryId: best.categoryId,
    occurredOn: best.occurredOn,
    cents: best.cents,
    description: best.row.description,
  }
}

/** Quantas vezes cada dia da semana cabe no período (índice = dia). */
export function weekdayCounts(period: Period): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0]
  const days = daysBetween(period.from, period.to) + 1
  if (days <= 0) return counts
  const start = weekdayOfDate(period.from)
  const weeks = Math.floor(days / 7)
  for (let i = 0; i < 7; i++) counts[i] = weeks
  for (let i = 0; i < days % 7; i++) {
    const day = (start + i) % 7
    counts[day] = (counts[day] ?? 0) + 1
  }
  return counts
}

export function isRecent(date: LocalDate, today: LocalDate): boolean {
  return date <= today && date >= addDays(today, -(RECENT_DAYS - 1))
}

/** O dia do mês em que o gasto acumulado passou de `limit`. */
export function dayPassing(
  flows: readonly InsightFlow[],
  month: YearMonth,
  limit: Cents,
): LocalDate | null {
  let running = 0
  for (const flow of within(flows, monthPeriod(month))) {
    running = sumCents([running, flow.cents])
    if (running > limit) return flow.occurredOn
  }
  return null
}

/** A maior queda de preço da série mensal (o espelho de priceChange). */
export function priceDropOf(
  charges: readonly SeriesCharge[],
): { fromCents: Cents; toCents: Cents; on: LocalDate } | null {
  const to = charges.at(-1)
  const from = charges.at(-2)
  if (to === undefined || from === undefined) return null
  const diff = from.amountCents - to.amountCents
  if (diff < PRICE_CHANGE_MIN_CENTS) return null
  if (diff * 100 < from.amountCents * PRICE_CHANGE_MIN_PERCENT) return null
  return { fromCents: from.amountCents, toCents: to.amountCents, on: to.occurredOn }
}

// ---------------------------------------------------------------------------
// Sequência sem gasto variável
// ---------------------------------------------------------------------------

export interface Streak {
  from: LocalDate
  to: LocalDate
  days: number
}

const streakCache = new WeakMap<InsightsInput, Streak[]>()

/**
 * Os trechos de dias seguidos sem gasto variável, do primeiro lançamento até
 * hoje, em ordem. Gasto fixo (conta que volta, assinatura) não quebra.
 */
export function streaksOf(input: InsightsInput): Streak[] {
  const cached = streakCache.get(input)
  if (cached !== undefined) return cached
  const streaks: Streak[] = []
  if (input.firstActivity !== null && input.firstActivity <= input.today) {
    const isFixed = fixedTest(input)
    const spent = new Set(
      contextOf(input)
        .expenses.filter((f) => f.cents > 0 && isFixed(f) === null)
        .map((f) => f.occurredOn),
    )
    let open: Streak | null = null
    for (let d = input.firstActivity; d <= input.today; d = addDays(d, 1)) {
      if (spent.has(d)) {
        open = null
        continue
      }
      if (open === null) {
        open = { from: d, to: d, days: 1 }
        streaks.push(open)
      } else {
        open.to = d
        open.days += 1
      }
    }
  }
  streakCache.set(input, streaks)
  return streaks
}

/**
 * O maior trecho; empate fica com o mais antigo. `achievedOn` é o dia em que
 * ele passou o recorde anterior.
 */
export function bestStreak(
  streaks: readonly Streak[],
): (Streak & { achievedOn: LocalDate }) | null {
  let best: (Streak & { achievedOn: LocalDate }) | null = null
  for (const streak of streaks) {
    const previous: number = best?.days ?? 0
    if (streak.days > previous) best = { ...streak, achievedOn: addDays(streak.from, previous) }
  }
  return best
}

// ---------------------------------------------------------------------------
// Salário
// ---------------------------------------------------------------------------

/** Os salários (só as categorias dos ajustes), somados por dia, em ordem. */
export function salariesOf(input: InsightsInput): DayAmount[] {
  const ids = new Set(input.settings.salaryCategoryIds)
  const byDay = new Map<LocalDate, Cents[]>()
  for (const f of contextOf(input).incomes) {
    const isSalary =
      (f.categoryId !== null && ids.has(f.categoryId)) || (f.rootId !== null && ids.has(f.rootId))
    if (!isSalary) continue
    const list = byDay.get(f.occurredOn)
    if (list === undefined) byDay.set(f.occurredOn, [f.cents])
    else list.push(f.cents)
  }
  return [...byDay]
    .map(([date, cents]) => ({ date, cents: sumCents(cents) }))
    .filter((s) => s.cents > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** O dia em que o gasto desde o salário (inclusive) alcançou o valor dele. */
export function reachDate(
  expenses: readonly InsightFlow[],
  salary: DayAmount,
  until: LocalDate,
): LocalDate | null {
  let running = 0
  for (const flow of within(expenses, { from: salary.date, to: until })) {
    running = sumCents([running, flow.cents])
    if (running >= salary.cents) return flow.occurredOn
  }
  return null
}

// ---------------------------------------------------------------------------
// Contas e cartões
// ---------------------------------------------------------------------------

/** Contas que não são cartão, sem as arquivadas. */
export function bankAccounts(input: InsightsInput): InsightAccount[] {
  return input.accounts.filter((a) => a.kind !== 'credit_card' && !a.archived)
}

export interface CardData {
  account: InsightAccount
  cycle: CardCycle
  rows: InsightRow[]
  statementInput: CardStatementInput
}

/** Cartões não arquivados com fechamento e vencimento cadastrados. */
const cardsCache = new WeakMap<InsightsInput, CardData[]>()

export function cardsOf(input: InsightsInput): CardData[] {
  const cached = cardsCache.get(input)
  if (cached !== undefined) return cached
  const cards: CardData[] = []
  for (const account of input.accounts) {
    if (account.kind !== 'credit_card' || account.archived) continue
    const cycle = cycleOf(account)
    if (cycle === null) continue
    const rows = input.rows.filter((r) => r.accountId === account.id)
    cards.push({
      account,
      cycle,
      rows,
      statementInput: {
        entries: rows,
        cycle,
        openingBalanceCents: account.openingBalanceCents,
        today: input.today,
      },
    })
  }
  cardsCache.set(input, cards)
  return cards
}

export interface MissingInstallment {
  /** Quando a parcela deve cair: a data da parcela k mais (j − k) meses. */
  on: LocalDate
  month: YearMonth
  opensOn: LocalDate
  closesOn: LocalDate
  /** Positivo: quanto vai cair. */
  cents: Cents
}

/**
 * Parcelas que o banco ainda não trouxe: num grupo cuja maior parcela gravada
 * é a k de N, as parcelas k+1 a N caem nas faturas seguintes, com o valor da
 * parcela k (ADR 0015: uma parcela por fatura).
 */
export function missingInstallments(card: CardData): MissingInstallment[] {
  const last = new Map<string, InsightRow>()
  for (const r of card.rows) {
    if (r.installmentGroupId === null || r.transferId !== null) continue
    if (r.installmentNumber === null || r.installmentCount === null) continue
    const seen = last.get(r.installmentGroupId)
    if (seen === undefined || (seen.installmentNumber ?? 0) < r.installmentNumber) {
      last.set(r.installmentGroupId, r)
    }
  }
  const missing: MissingInstallment[] = []
  for (const r of last.values()) {
    const number = r.installmentNumber ?? 0
    const count = r.installmentCount ?? 0
    if (r.amountCents >= 0) continue
    const base = statementOf(r.occurredOn, card.cycle).month
    for (let k = number + 1; k <= count; k++) {
      const period = statementPeriod(shiftMonth(base, k - number), card.cycle)
      // A data fica dentro do período da fatura em que a parcela cai, para
      // a data e a fatura nunca discordarem (mês curto, fechamento no fim).
      const on = addMonthsClamped(r.occurredOn, k - number)
      const closingEve = addDays(period.closesOn, -1)
      missing.push({
        on: on < period.opensOn ? period.opensOn : on > closingEve ? closingEve : on,
        month: period.month,
        opensOn: period.opensOn,
        closesOn: period.closesOn,
        cents: -r.amountCents,
      })
    }
  }
  return missing
}

// ---------------------------------------------------------------------------
// Conquistas
// ---------------------------------------------------------------------------

export interface Unlock {
  on: LocalDate | null
  progress: { current: number; target: number }
}

function binary(on: LocalDate | null): Unlock {
  return { on, progress: { current: on === null ? 0 : 1, target: 1 } }
}

/** Meses em que começou uma compra parcelada nova (parcela 1). */
function newInstallmentMonths(input: InsightsInput): Set<YearMonth> {
  const months = new Set<YearMonth>()
  const firstOfGroup = new Map<string, LocalDate>()
  const numbered = new Set<string>()
  for (const r of input.rows) {
    if (r.installmentGroupId === null || r.transferId !== null) continue
    if (r.installmentNumber !== null) {
      numbered.add(r.installmentGroupId)
      if (r.installmentNumber === 1) months.add(monthOf(r.occurredOn))
    }
    const first = firstOfGroup.get(r.installmentGroupId)
    if (first === undefined || r.occurredOn < first)
      firstOfGroup.set(r.installmentGroupId, r.occurredOn)
  }
  for (const [group, first] of firstOfGroup) if (!numbered.has(group)) months.add(monthOf(first))
  return months
}

/**
 * Quando cada conquista liberou (a primeira vez) e o progresso. Só conta mês
 * fechado com algum lançamento: mês sem uso do app não é mês sem gasto.
 */
export function achievementDates(input: InsightsInput): Record<AchievementId, Unlock> {
  const { expenses, expensesByMonth, incomesByMonth } = contextOf(input)
  const first = input.firstActivity
  const firstMonth = first === null ? null : monthOf(first)
  const months = closedMonths(input)
  const small = isSmall(input)
  const feeMonths = new Set(
    feeFlows(input)
      .filter((f) => f.cents > 0)
      .map((f) => monthOf(f.occurredOn)),
  )
  const newInstallments = newInstallmentMonths(input)
  const spentIn = (m: YearMonth) => inMonth(expensesByMonth, m)
  const earnedIn = (m: YearMonth) => inMonth(incomesByMonth, m)
  const hasActivity = (m: YearMonth) => spentIn(m).length > 0 || earnedIn(m).length > 0
  const endOf = (m: YearMonth) => monthPeriod(m).to
  const firstMonthWhere = (test: (m: YearMonth) => boolean) => {
    const found = months.find(test)
    return found === undefined ? null : endOf(found)
  }

  const blue = firstMonthWhere((m) => total(earnedIn(m)) > total(spentIn(m)))
  const belowAverage = firstMonthWhere((m) => {
    const history = historyMonths(m, first)
    if (history.length === 0 || spentIn(m).length === 0) return false
    return total(spentIn(m)) < averageOf(history.map((h) => total(spentIn(h))))
  })
  const streaks = streaksOf(input)
  const week = streaks.find((s) => s.days >= STREAK_TARGET)
  const longest = streaks.reduce((max, s) => Math.max(max, s.days), 0)
  const noFees = firstMonthWhere(
    (m) => firstMonth !== null && m > firstMonth && hasActivity(m) && !feeMonths.has(m),
  )
  const salaries = salariesOf(input)
  let salaryLasted: LocalDate | null = null
  for (let i = 0; i + 1 < salaries.length; i++) {
    const salary = salaries[i]
    const next = salaries[i + 1]
    if (salary === undefined || next === undefined || next.date > input.today) break
    const spent = total(within(expenses, { from: salary.date, to: addDays(next.date, -1) }))
    if (spent < salary.cents) {
      salaryLasted = next.date
      break
    }
  }
  const fewerSmall = firstMonthWhere((m) => {
    const previous = shiftMonth(m, -1)
    if (firstMonth === null || previous < firstMonth || !hasActivity(m)) return false
    const before = spentIn(previous).filter(small).length
    return before > 0 && spentIn(m).filter(small).length < before
  })
  const noNewInstallment = firstMonthWhere(
    (m) => firstMonth !== null && m > firstMonth && hasActivity(m) && !newInstallments.has(m),
  )
  const anniversary = first === null ? null : addMonthsClamped(first, 12)
  const historyDays = first === null ? 0 : Math.max(daysBetween(first, input.today), 0)

  return {
    'mes-no-azul': binary(blue),
    'abaixo-da-media': binary(belowAverage),
    'semana-sem-variavel': {
      on: week === undefined ? null : addDays(week.from, STREAK_TARGET - 1),
      progress: { current: Math.min(longest, STREAK_TARGET), target: STREAK_TARGET },
    },
    'mes-sem-juros': binary(noFees),
    'salario-durou': binary(salaryLasted),
    'menos-gastinhos': binary(fewerSmall),
    'sem-parcela-nova': binary(noNewInstallment),
    'um-ano-de-fin4n': {
      on: anniversary !== null && anniversary <= input.today ? anniversary : null,
      progress: { current: Math.min(historyDays, YEAR_DAYS), target: YEAR_DAYS },
    },
  }
}
