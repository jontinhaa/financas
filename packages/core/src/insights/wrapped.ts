/**
 * A retrospectiva (plano dos painéis, seção 3.3; ADR 0035): uma lista de
 * telas, cada uma também uma entrada do catálogo, montada só com as funções
 * dos painéis.
 */
import type { YearMonth } from '../ledger/month.ts'
import type { Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'
import type { InsightsInput } from './input.ts'
import { contextOf, divideCents, inMonth, monthPeriod, monthsIn, total, within } from './context.ts'
import { biggestOf } from './derive.ts'
import {
  biggestPurchase,
  heaviestMonths,
  RECORD_KINDS,
  records,
  topPlaces,
  weekdaySpend,
  type MonthAmount,
  type NotableTransaction,
  type PlaceStat,
  type RecordKind,
  type Weekday,
} from './panels.ts'
import { periodDays, type Period } from './period.ts'

export const WRAPPED_SCREEN_IDS = [
  'retro-total',
  'retro-meses',
  'retro-dia-perigoso',
  'retro-lugar',
  'retro-maior-compra',
  'retro-resumo',
  'retro-recorde',
] as const
export type WrappedScreenId = (typeof WRAPPED_SCREEN_IDS)[number]

export type WrappedScreen =
  | { id: 'retro-total'; totalCents: Cents; days: number; dailyAverageCents: Cents }
  | { id: 'retro-meses'; heaviest: MonthAmount; lightest: MonthAmount }
  | { id: 'retro-dia-perigoso'; weekday: Weekday; dailyAverageCents: Cents }
  /** A tela revela o nome ao tocar. */
  | { id: 'retro-lugar'; place: PlaceStat }
  | {
      id: 'retro-maior-compra'
      byMonth: { month: YearMonth; purchase: NotableTransaction }[]
    }
  | {
      id: 'retro-resumo'
      totalCents: Cents
      heaviestMonth: YearMonth | null
      topWeekday: Weekday | null
      topPlaceLabel: string | null
      biggestPurchaseCents: Cents | null
    }
  /** Tela de evento: só existe quando records() marca algo recente. */
  | { id: 'retro-recorde'; record: RecordKind; achievedOn: LocalDate; cents: Cents | null }

export interface Wrapped {
  period: Period
  /** Na ordem de exibição; tela sem dado fica de fora. */
  screens: WrappedScreen[]
}

/** retrospectiva */
export function wrapped(input: InsightsInput, period: Period): Wrapped {
  const { expenses, expensesByMonth } = contextOf(input)
  const spent = within(expenses, period)
  if (!spent.some((f) => f.cents > 0)) return { period, screens: [] }
  const screens: WrappedScreen[] = []

  const totalCents = total(spent)
  const days = periodDays(period)
  screens.push({
    id: 'retro-total',
    totalCents,
    days,
    dailyAverageCents: divideCents(totalCents, days),
  })

  const months = heaviestMonths(input, period)
  const heaviest = months[0]
  const lightest = months.at(-1)
  if (months.length >= 2 && heaviest !== undefined && lightest !== undefined) {
    screens.push({ id: 'retro-meses', heaviest, lightest })
  }

  const week = weekdaySpend(input, period)
  const topDay = week.days.find((d) => d.weekday === week.top)
  if (week.top !== null && topDay !== undefined) {
    screens.push({
      id: 'retro-dia-perigoso',
      weekday: week.top,
      dailyAverageCents: topDay.averageCents,
    })
  }

  const place = topPlaces(input, period)[0]
  if (place !== undefined) screens.push({ id: 'retro-lugar', place })

  const byMonth: { month: YearMonth; purchase: NotableTransaction }[] = []
  for (const month of monthsIn(period)) {
    const own = monthPeriod(month)
    const clipped = {
      from: own.from < period.from ? period.from : own.from,
      to: own.to > period.to ? period.to : own.to,
    }
    // Dentro do mês já separado, sem varrer o histórico para cada mês.
    const purchase = biggestOf(within(inMonth(expensesByMonth, month), clipped))
    if (purchase !== null) byMonth.push({ month, purchase })
  }
  if (byMonth.length > 0) screens.push({ id: 'retro-maior-compra', byMonth })

  const biggest = biggestPurchase(input, period)
  screens.push({
    id: 'retro-resumo',
    totalCents,
    heaviestMonth: heaviest !== undefined && heaviest.cents > 0 ? heaviest.month : null,
    topWeekday: week.top,
    topPlaceLabel: place?.label ?? null,
    biggestPurchaseCents: biggest?.cents ?? null,
  })

  const record = recentRecord(input, period)
  if (record !== null) screens.push(record)
  return { period, screens }
}

/** O primeiro recorde recente (na ordem de RECORD_KINDS) batido dentro do período. */
function recentRecord(input: InsightsInput, period: Period): WrappedScreen | null {
  const all = records(input)
  const candidates: Record<
    RecordKind,
    { achievedOn: LocalDate; isRecent: boolean; cents: Cents | null } | null
  > = {
    'biggest-day': all.biggestDay && { ...all.biggestDay, cents: all.biggestDay.value.cents },
    'biggest-purchase': all.biggestPurchase && {
      ...all.biggestPurchase,
      cents: all.biggestPurchase.value.cents,
    },
    'heaviest-month': all.heaviestMonth && {
      ...all.heaviestMonth,
      cents: all.heaviestMonth.value.cents,
    },
    'lightest-month': all.lightestMonth && {
      ...all.lightestMonth,
      cents: all.lightestMonth.value.cents,
    },
    'longest-streak': all.longestStreak && { ...all.longestStreak, cents: null },
  }
  for (const record of RECORD_KINDS) {
    const found = candidates[record]
    if (!found?.isRecent) continue
    if (found.achievedOn < period.from || found.achievedOn > period.to) continue
    return { id: 'retro-recorde', record, achievedOn: found.achievedOn, cents: found.cents }
  }
  return null
}
