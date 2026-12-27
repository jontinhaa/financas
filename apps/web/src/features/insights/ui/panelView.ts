/**
 * O que os cartões dos painéis e as telas da retrospectiva usam para mostrar
 * os números (ADR 0036): nomes de categoria e de conta, a cor fixa de cada
 * categoria, os rótulos de período e os formatos de percentual e de taxa.
 * Tudo puro, sem React: o teste confere sem montar tela.
 */
import {
  categoryRanking,
  isLocalDate,
  resolvePeriod,
  type InsightsInput,
  type LocalDate,
  type Period,
  type PeriodPreset,
  type Weekday,
  type YearMonth,
} from '@financas/core'

import { formatNumericDay } from '@financas/app-data/lib/format.ts'

/** As oito cores de categoria, na ordem fixa do index.css. */
export const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
  'var(--chart-7)',
  'var(--chart-8)',
] as const
export const OTHER_COLOR = 'var(--chart-other)'

export const UNCATEGORIZED = 'Sem categoria'
export const OTHERS = 'Outras'

/** Domingo primeiro, como Date.getUTCDay e o core. */
export const WEEKDAY_NAMES = [
  'domingo',
  'segunda',
  'terça',
  'quarta',
  'quinta',
  'sexta',
  'sábado',
] as const

export function weekdayName(day: Weekday): string {
  return WEEKDAY_NAMES[day]
}

export function categoryName(input: InsightsInput, id: string | null): string {
  if (id === null) return UNCATEGORIZED
  return input.categories.find((c) => c.id === id)?.name ?? UNCATEGORIZED
}

export function accountName(input: InsightsInput, id: string): string {
  return input.accounts.find((a) => a.id === id)?.name ?? 'Conta'
}

/**
 * A cor de cada categoria segue a categoria, nunca a posição dela no gráfico
 * (regra do dataviz): as oito que mais pesaram no histórico inteiro ficam com
 * as oito cores, nessa ordem, e trocar o período não repinta ninguém. Uma
 * categoria fora das oito pega emprestada, no gráfico em que aparece, uma cor
 * que nenhuma outra dele usa.
 */
export function categoryColors(input: InsightsInput): ReadonlyMap<string | null, string> {
  const all = resolvePeriod('all', input.today, input.firstActivity)
  const map = new Map<string | null, string>()
  for (const [i, item] of categoryRanking(input, all)
    .items.slice(0, CHART_COLORS.length)
    .entries()) {
    const color = CHART_COLORS[i]
    if (color !== undefined) map.set(item.categoryId, color)
  }
  return map
}

/** As cores de uma lista de categorias de um gráfico, sem repetir nenhuma. */
export function colorsFor(
  fixed: ReadonlyMap<string | null, string>,
  ids: readonly (string | null)[],
): string[] {
  const used = new Set(ids.map((id) => fixed.get(id)).filter((c) => c !== undefined))
  const free = CHART_COLORS.filter((c) => !used.has(c))
  return ids.map((id) => fixed.get(id) ?? free.shift() ?? OTHER_COLOR)
}

/** Décimos de percentual inteiros: 123 → "12,3%". */
export function formatShareTenths(tenths: number): string {
  const whole = Math.trunc(tenths / 10)
  const decimal = Math.abs(tenths % 10)
  return `${String(whole)},${String(decimal)}%`
}

/** Pontos-base: 1450 → "14,50%". */
export function formatRate(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100)
  const rest = String(Math.abs(basisPoints % 100)).padStart(2, '0')
  return `${String(whole)},${rest}%`
}

/** Pontos-base para o campo: 1450 → "14,50". */
export function rateToInput(basisPoints: number): string {
  return formatRate(basisPoints).slice(0, -1)
}

/** Percentual inteiro, arredondado, de uma parte num todo (só exibição). */
export function percentOf(part: number, whole: number): number {
  if (whole <= 0) return 0
  return Math.round((part * 100) / whole)
}

const shortMonth = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
const longMonth = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })

/** "dez." */
export function formatShortMonth(month: YearMonth): string {
  return shortMonth.format(new Date(`${month}-01T00:00:00Z`))
}

/** "dezembro" */
export function formatMonthName(month: YearMonth): string {
  return longMonth.format(new Date(`${month}-01T00:00:00Z`))
}

/** O período dos cartões: um dos quatro, ou um intervalo escolhido. */
export type PanelPeriodChoice =
  { preset: Exclude<PeriodPreset, 'custom'> } | { preset: 'custom'; from: LocalDate; to: LocalDate }

export function periodOf(choice: PanelPeriodChoice, input: InsightsInput): Period {
  if (choice.preset === 'custom') {
    return resolvePeriod('custom', input.today, input.firstActivity, {
      from: choice.from,
      to: choice.to,
    })
  }
  return resolvePeriod(choice.preset, input.today, input.firstActivity)
}

/** Como o período aparece em cima de cada cartão e na seção. */
export function periodLabel(choice: PanelPeriodChoice): string {
  switch (choice.preset) {
    case 'week':
      return 'Esta semana'
    case 'month':
      return 'Este mês'
    case 'year':
      return 'Este ano'
    case 'all':
      return 'Desde o começo'
    case 'custom':
      return `${formatNumericDay(choice.from)} a ${formatNumericDay(choice.to)}`
  }
}

/** Um intervalo válido: duas datas, em ordem, sem passar de hoje. */
export function validCustom(from: string, to: string, today: LocalDate): boolean {
  return isLocalDate(from) && isLocalDate(to) && from <= to && to <= today
}

/** "no domingo", "na segunda". */
export function onWeekday(day: Weekday): string {
  return `${day === 0 || day === 6 ? 'no' : 'na'} ${weekdayName(day)}`
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
