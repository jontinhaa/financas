/** Nomes, cores e frases dos painéis. Os números vêm prontos do core. */
import {
  resolvePeriod,
  type CategorySlice,
  type InsightsInput,
  type LocalDate,
  type Period,
  type Weekday,
  type YearMonth,
  monthName,
  monthOf,
} from '@financas/core'

import { chart, color } from '../../theme/tokens.ts'
import { lookOf } from '../ledger/categoryLook.ts'

export type PanelPeriod = 'week' | 'month' | 'year' | 'all'

export const PERIODS: readonly { value: PanelPeriod; label: string }[] = [
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mês' },
  { value: 'year', label: 'Ano' },
  { value: 'all', label: 'Tudo' },
]

export const periodOf = (preset: PanelPeriod, input: InsightsInput): Period =>
  resolvePeriod(preset, input.today, input.firstActivity)

/** "nesta semana", "em dezembro", "em 2026", "desde o começo". */
export function periodWords(preset: PanelPeriod, today: LocalDate): string {
  switch (preset) {
    case 'week':
      return 'nesta semana'
    case 'month':
      return `em ${monthName(monthOf(today))}`
    case 'year':
      return `em ${today.slice(0, 4)}`
    case 'all':
      return 'desde o começo'
  }
}

/** Domingo primeiro, como o core. */
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const
export const weekdayName = (day: number): string => WEEKDAYS[day] ?? ''
/** Segunda primeiro, como o calendário daqui. */
export const WEEK_ORDER: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0]

export function categoryName(input: InsightsInput, id: string | null): string {
  return input.categories.find((c) => c.id === id)?.name ?? 'Sem categoria'
}
export const accountName = (input: InsightsInput, id: string): string =>
  input.accounts.find((a) => a.id === id)?.name ?? 'Conta'

/**
 * A mesma cor que a categoria tem no resto do app. Se duas do gráfico caíram na
 * mesma, a segunda pega uma livre: fatia vizinha igual não se lê.
 */
export function categoryTints(input: InsightsInput, ids: readonly (string | null)[]): string[] {
  const used = new Set<string>()
  return ids.map((id) => {
    const own = input.categories.find((c) => c.id === id)
    const tint = own === undefined ? color.sub : lookOf(own).tint
    const pick = used.has(tint) ? (chart.find((c) => !used.has(c)) ?? color.trace) : tint
    used.add(pick)
    return pick
  })
}

/** Menos de 1% não vira zero. */
export const shareText = ({ sharePercent, cents }: CategorySlice): string =>
  sharePercent === 0 && cents > 0 ? '<1%' : `${String(sharePercent)}%`

export const percentOf = (part: number, whole: number): number =>
  whole <= 0 ? 0 : Math.round((part * 100) / whole)

export const times = (count: number): string => (count === 1 ? '1 vez' : `${String(count)} vezes`)
export const days = (count: number): string => (count === 1 ? '1 dia' : `${String(count)} dias`)
export const capital = (text: string): string =>
  text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

/** "novembro", e com o ano quando não é o de agora. */
export function monthText(month: YearMonth, today: LocalDate): string {
  const year = month.slice(0, 4)
  return year === today.slice(0, 4) ? monthName(month) : `${monthName(month)} de ${year}`
}
