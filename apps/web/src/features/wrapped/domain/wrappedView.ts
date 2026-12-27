/**
 * Os textos da retrospectiva que não dependem de React: título do período,
 * nome de cada recorde e os dados da imagem do resumo.
 */
import type { Period, RecordKind, WrappedScreen } from '@financas/core'

import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import {
  capitalize,
  formatMonthName,
  weekdayName,
  type PanelPeriodChoice,
} from '../../insights/ui/panelView.ts'
import type { SummaryImage } from './shareImage.ts'

/** "Retrospectiva 2026", "Retrospectiva de dezembro". */
export function wrappedTitle(choice: PanelPeriodChoice, period: Period): string {
  switch (choice.preset) {
    case 'year':
      return `Retrospectiva ${period.from.slice(0, 4)}`
    case 'month':
      return `Retrospectiva de ${formatMonthName(period.from.slice(0, 7))}`
    case 'all':
      return 'Retrospectiva desde o começo'
    default:
      return 'Retrospectiva'
  }
}

/** "01 de jan. a 17 de dez." */
export function periodRange(period: Period): string {
  return `${formatShortDay(period.from)} a ${formatShortDay(period.to)}`
}

export const RECORD_TITLES: Record<RecordKind, string> = {
  'biggest-day': 'Seu dia de maior gasto',
  'biggest-purchase': 'Sua maior compra',
  'heaviest-month': 'Seu mês mais pesado',
  'lightest-month': 'Seu mês mais leve',
  'longest-streak': 'Sua maior sequência sem gastar',
}

type Summary = Extract<WrappedScreen, { id: 'retro-resumo' }>

export function summaryImage(screen: Summary, title: string, period: Period): SummaryImage {
  const rows: { label: string; value: string }[] = []
  if (screen.heaviestMonth !== null) {
    rows.push({
      label: 'Mês mais pesado',
      value: capitalize(formatMonthName(screen.heaviestMonth)),
    })
  }
  if (screen.topWeekday !== null) {
    rows.push({ label: 'Dia de mais gasto', value: capitalize(weekdayName(screen.topWeekday)) })
  }
  if (screen.topPlaceLabel !== null) {
    rows.push({ label: 'Onde mais gastou', value: screen.topPlaceLabel })
  }
  if (screen.biggestPurchaseCents !== null) {
    rows.push({ label: 'Maior compra', value: formatBRL(screen.biggestPurchaseCents) })
  }
  return { title, periodText: periodRange(period), totalText: formatBRL(screen.totalCents), rows }
}

/** O nome do arquivo leva só as datas, nada pessoal. */
export function imageFilename(period: Period): string {
  return `fin4n-retrospectiva-${period.from}-a-${period.to}.png`
}

/** A cor de destaque de cada tela, das cores dos gráficos. */
export const SCREEN_ACCENT: Record<WrappedScreen['id'], string> = {
  'retro-total': 'var(--chart-1)',
  'retro-meses': 'var(--chart-2)',
  'retro-dia-perigoso': 'var(--chart-5)',
  'retro-lugar': 'var(--chart-3)',
  'retro-maior-compra': 'var(--chart-4)',
  'retro-resumo': 'var(--chart-6)',
  'retro-recorde': 'var(--chart-4)',
}
