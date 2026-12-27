/**
 * "Tua semana" (ADR 0047): a semana de segunda a domingo contra uma semana
 * normal, a maior compra, o que mais pesou e os dias sem gasto.
 */
import { sumCents, type Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'
import { contextOf, daysBetween, total, within, type InsightFlow } from './context.ts'
import { biggestPurchaseOf } from './derive.ts'
import type { InsightsInput } from './input.ts'
import type { NotableTransaction } from './panels.ts'
import { weekdayOf, type Period } from './period.ts'

/** Semanas que formam a "normal". */
export const WEEK_HISTORY = 8
/** Com menos que isto não existe semana normal ainda. */
export const WEEK_MIN_HISTORY = 3

export interface WeekReview {
  period: Period
  /** false = a semana ainda corre, e a comparação vai até o mesmo dia. */
  complete: boolean
  spentCents: Cents
  /** Mediana das últimas semanas, no mesmo trecho; null = histórico curto. */
  normalCents: Cents | null
  biggest: NotableTransaction | null
  topCategory: { categoryId: string | null; cents: Cents } | null
  /** Dias já vividos sem nenhum gasto. */
  quietDays: number
  days: { date: LocalDate; cents: Cents }[]
}

/** A semana para olhar: na segunda, a que acabou; nos outros dias, a de agora. */
export function weekToReview(today: LocalDate): Period {
  const sinceMonday = (weekdayOf(today) + 6) % 7
  if (sinceMonday === 0) return { from: addDays(today, -7), to: addDays(today, -1) }
  return { from: addDays(today, -sinceMonday), to: today }
}

export function weekReview(input: InsightsInput): WeekReview {
  const { expenses } = contextOf(input)
  const period = weekToReview(input.today)
  const length = daysBetween(period.from, period.to)
  const spent = within(expenses, period)

  const past: Cents[] = []
  for (let back = 1; back <= WEEK_HISTORY; back++) {
    const from = addDays(period.from, -7 * back)
    if (input.firstActivity === null || from < input.firstActivity) break
    past.push(total(within(expenses, { from, to: addDays(from, length) })))
  }

  const byDay = Array.from({ length: length + 1 }, (_, i) => {
    const date = addDays(period.from, i)
    return { date, cents: total(spent.filter((f) => f.occurredOn === date)) }
  })
  return {
    period,
    complete: length === 6 && period.to < input.today,
    spentCents: total(spent),
    normalCents: past.length < WEEK_MIN_HISTORY ? null : median(past),
    biggest: biggestPurchaseOf(input, spent),
    topCategory: topRoot(spent),
    quietDays: byDay.filter((d) => d.cents <= 0).length,
    days: byDay,
  }
}

function topRoot(flows: readonly InsightFlow[]): WeekReview['topCategory'] {
  const sums = new Map<string | null, Cents>()
  for (const f of flows) sums.set(f.rootId, sumCents([sums.get(f.rootId) ?? 0, f.cents]))
  const [first] = [...sums].sort((a, b) => b[1] - a[1])
  return first === undefined || first[1] <= 0 ? null : { categoryId: first[0], cents: first[1] }
}

function median(values: readonly Cents[]): Cents {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const high = sorted[mid] ?? 0
  return sorted.length % 2 === 1 ? high : Math.round(sumCents([sorted[mid - 1] ?? 0, high]) / 2)
}
