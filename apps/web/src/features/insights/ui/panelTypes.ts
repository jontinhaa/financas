import type { InsightsInput, Period } from '@financas/core'
import type { ComponentType } from 'react'

import type { PanelPeriodChoice } from './panelView.ts'

/** O que todo cartão recebe: a entrada já montada e o período escolhido. */
export interface PanelContext {
  input: InsightsInput
  period: Period
  choice: PanelPeriodChoice
  /** A cor fixa de cada categoria (panelView.categoryColors). */
  colors: ReadonlyMap<string | null, string>
}

export interface PanelDefinition {
  Component: ComponentType<{ ctx: PanelContext }>
  /**
   * O que aparece ao lado do título nos cartões que não seguem o período
   * escolhido ("Hoje", "Faturas abertas"). Sem isso, vale o rótulo do período.
   */
  context?: (ctx: PanelContext) => string
  /** Ocupa as duas colunas no computador. */
  wide?: boolean
}
