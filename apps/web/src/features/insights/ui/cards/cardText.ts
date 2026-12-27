/**
 * Textos curtos dos cartões que não são componentes (o contexto que aparece
 * em cima do cartão e a comparação "a mais / a menos").
 */
import { monthlyAverages, monthOf } from '@financas/core'

import { formatBRL } from '@financas/app-data/lib/format.ts'
import type { PanelContext } from '../panelTypes.ts'
import { capitalize, formatMonthName } from '../panelView.ts'

/** Quantos meses fechados entram nas médias mensais. */
export const AVERAGE_MONTHS = 6

/** "R$ 50,00 a mais que em novembro". Sem verde nem vermelho: mudança não é entrada nem saída. */
export function versus(diff: number, what: string): string {
  if (diff === 0) return `o mesmo que ${what}`
  return `${formatBRL(Math.abs(diff))} a ${diff > 0 ? 'mais' : 'menos'} que ${what}`
}

export function monthContext(ctx: PanelContext): string {
  return `${capitalize(formatMonthName(monthOf(ctx.input.today)))} até hoje`
}

export function mediasContext(ctx: PanelContext): string {
  const m = monthlyAverages(ctx.input, AVERAGE_MONTHS)
  return m.months <= 1 ? 'Último mês fechado' : `Últimos ${String(m.months)} meses fechados`
}
