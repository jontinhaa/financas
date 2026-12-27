/**
 * Foco do mês, pelo Pirarucu 🐟 (ADR 0028): avisa quando a categoria chega ao
 * número de vezes combinado e, uma vez, quando passa. Nunca a cada gasto.
 *
 * Conta as saídas comuns do mês na categoria e nas filhas (sem transferência
 * e sem estorno). O limite entra na chave do aviso: se a pessoa mudar o
 * número, o aviso volta a valer para o novo limite.
 */
import { focusFilterSchema, type FocusFilter } from '../alerts/focusFilter.ts'
import { spendingByCategory } from '../dashboard/budget.ts'
import { expenseCountByCategory } from '../dashboard/closing.ts'
import { monthOf, monthRange } from '../ledger/month.ts'
import type { MonitorContext } from './context.ts'
import type { AlertPayload } from './payload.ts'
import type { MonitorInput } from './types.ts'

export interface FocusFinding {
  ruleId: string
  dedupeKey: string
  payload: AlertPayload
}

const DAY_MS = 86_400_000

/** Dias que ainda faltam depois de hoje até o mês virar (último dia = 0). */
export function daysLeftInMonth(today: string): number {
  const { nextFirst } = monthRange(monthOf(today))
  return Math.round((Date.parse(nextFirst) - Date.parse(today)) / DAY_MS) - 1
}

function countOf(input: MonitorInput, filter: FocusFilter): number {
  const parents = new Map(input.categories.map((c) => [c.id, c.parentId]))
  const sofar = input.transactions.filter(
    (t) => monthOf(t.occurredOn) === filter.month && t.occurredOn <= input.now.date,
  )
  return expenseCountByCategory(sofar, parents).get(filter.categoryId) ?? 0
}

export function monthFocusAlerts(input: MonitorInput, context: MonitorContext): FocusFinding[] {
  const month = monthOf(input.now.date)
  return (input.customRules ?? []).flatMap((rule) => {
    // Filtro fora do formato pula só esta regra: os vigias embutidos seguem.
    const parsed = focusFilterSchema.safeParse(rule.filter)
    if (!parsed.success || parsed.data.month !== month) return []
    const filter = parsed.data
    const count = countOf(input, filter)
    if (count < filter.maxCount) return []
    const stage = count === filter.maxCount ? ('at' as const) : ('over' as const)
    const flows = (context.byMonth.get(month) ?? []).filter((f) => f.occurredOn <= input.now.date)
    const spentCents = spendingByCategory(flows, context.parents).get(filter.categoryId) ?? 0
    return [
      {
        ruleId: rule.id,
        dedupeKey: `focus:${rule.id}:${month}:${String(filter.maxCount)}:${stage}`,
        payload: {
          type: 'month_focus' as const,
          month,
          categoryId: filter.categoryId,
          count,
          maxCount: filter.maxCount,
          spentCents: Math.max(0, spentCents),
          stage,
          daysLeft: daysLeftInMonth(input.now.date),
        },
      },
    ]
  })
}
