import type { Category, Transaction } from '@financas/app-data/ledger/domain/types.ts'
import {
  addDays,
  currentMonth,
  monthRange,
  resolvePeriod,
  monthOf,
  shiftMonth,
  spanText,
  sumCents,
  type Cents,
  type LedgerFilter,
  type LocalDate,
} from '@financas/core'

export type PeriodKey = 'all' | 'week' | 'month' | 'last_month' | 'days90' | 'year'

export const PERIODS: readonly { value: PeriodKey; label: string }[] = [
  { value: 'all', label: 'Tudo' },
  { value: 'week', label: 'Esta semana' },
  { value: 'month', label: 'Este mês' },
  { value: 'last_month', label: 'Mês passado' },
  { value: 'days90', label: '90 dias' },
  { value: 'year', label: 'Este ano' },
]

const shortDate = (date: LocalDate, today: LocalDate) =>
  `${String(Number(date.slice(8, 10)))} de ${spanText([monthOf(date)]).slice(0, 3)}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` de ${date.slice(0, 4)}`}`

/** Período pronto → datas incluídas. */
export function periodRange(
  key: PeriodKey,
  now: Date,
  today: LocalDate,
): Pick<LedgerFilter, 'from' | 'to'> {
  const month = currentMonth(now)
  const whole = (m: string) => {
    const range = monthRange(m)
    return { from: range.first, to: addDays(range.nextFirst, -1) }
  }
  switch (key) {
    case 'all':
      return { from: null, to: null }
    case 'week':
      return { from: resolvePeriod('week', today, null).from, to: today }
    case 'month':
      return whole(month)
    case 'last_month':
      return whole(shiftMonth(month, -1))
    case 'days90':
      return { from: addDays(today, -89), to: today }
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` }
  }
}

/** Total sem período engana: ", desde jan. de 2026" ou ", de 1 a 31 de dez". */
export function periodText(
  { from, to }: Pick<LedgerFilter, 'from' | 'to'>,
  oldest: LocalDate | undefined,
  today: LocalDate,
): string {
  if (from === null) return oldest === undefined ? '' : `, desde ${monthYear(oldest)}`
  return `, de ${shortDate(from, today)} a ${shortDate(to ?? today, today)}`
}

const monthYear = (date: LocalDate) => `${spanText([monthOf(date)])} de ${date.slice(0, 4)}`

/** Escolher a mãe inclui as filhas. */
export function withChildren(ids: readonly (string | null)[], categories: readonly Category[]) {
  return [
    ...ids,
    ...categories.filter((c) => c.parentId !== null && ids.includes(c.parentId)).map((c) => c.id),
  ]
}

/** O que saiu e o que entrou nas linhas achadas; dinheiro entre contas não soma. */
export function searchTotals(rows: readonly Transaction[]): {
  count: number
  outCents: Cents
  inCents: Cents
} {
  const real = rows.filter((r) => r.transferId === null)
  const out = sumCents(real.filter((r) => r.amountCents < 0).map((r) => r.amountCents))
  return {
    count: rows.length,
    outCents: out === 0 ? 0 : -out,
    inCents: sumCents(real.filter((r) => r.amountCents > 0).map((r) => r.amountCents)),
  }
}
