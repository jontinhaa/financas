/**
 * Pirarucu: fechamento do mês (ADR 0009). No dia marcado na regra (padrão:
 * dia 1), fecha o mês anterior: gasto e receita, diferença para a média, as
 * categorias que mais subiram e mais caíram e os tetos que passaram.
 *
 * A "previsão do próximo" é a média de gasto dos últimos meses, dita como
 * tal. A previsão com saldo e faturas fica no painel, que tem esses dados.
 */
import { budgetProgress, effectiveBudgets, spendingByCategory } from '../dashboard/budget.ts'
import { categoryComparison } from '../dashboard/comparison.ts'
import { averageCents, totalsOf } from '../dashboard/flows.ts'
import { historyMonths } from '../dashboard/history.ts'
import { monthOf, shiftMonth } from '../ledger/month.ts'
import { sumCents } from '../money.ts'
import { monthFlows, type MonitorContext } from './context.ts'
import { MAX_ITEMS_PER_ALERT, type CategoryDelta, type MonthlyClosePayload } from './payload.ts'
import { isScheduledDue } from './schedule.ts'
import type { MonitorInput, MonitorRule } from './types.ts'

export const MONTHLY_CLOSE_DEFAULT_DAY = 1

export interface MonthlyCloseFinding {
  dedupeKey: string
  payload: MonthlyClosePayload
}

export function monthlyClose(
  input: MonitorInput,
  context: MonitorContext,
  rule: MonitorRule,
): MonthlyCloseFinding[] {
  const day = rule.dayOfMonth ?? MONTHLY_CLOSE_DEFAULT_DAY
  if (!isScheduledDue(input.now, day, rule.localTime)) return []
  if (input.firstActivity === null) return []
  const current = monthOf(input.now.date)
  const closed = shiftMonth(current, -1)
  // Mês anterior ao primeiro lançamento não tem o que fechar.
  if (monthOf(input.firstActivity) > closed) return []

  const flows = context.byMonth.get(closed) ?? []
  const history = monthFlows(context, historyMonths(closed, input.firstActivity))
  const totals = totalsOf(flows)
  const averageSpentCents =
    history.length === 0 ? null : averageCents(history.map((h) => totalsOf(h.flows).spentCents))

  const deltas: CategoryDelta[] =
    history.length === 0
      ? []
      : categoryComparison({ flows, history, parents: context.parents }).flatMap((c) =>
          c.categoryId === null || c.diffCents === 0
            ? []
            : [
                {
                  categoryId: c.categoryId,
                  currentCents: c.currentCents,
                  averageCents: c.averageCents,
                },
              ],
        )
  const diff = (d: CategoryDelta) => sumCents([d.currentCents, -d.averageCents])
  const up = deltas
    .filter((d) => diff(d) > 0)
    .sort((a, b) => diff(b) - diff(a) || a.categoryId.localeCompare(b.categoryId))
    .slice(0, MAX_ITEMS_PER_ALERT)
  const down = deltas
    .filter((d) => diff(d) < 0)
    .sort((a, b) => diff(a) - diff(b) || a.categoryId.localeCompare(b.categoryId))
    .slice(0, MAX_ITEMS_PER_ALERT)

  const overBudget = budgetProgress(
    effectiveBudgets(closed, input.budgets),
    spendingByCategory(flows, context.parents),
  )
    .filter((b) => b.level === 'over')
    .slice(0, MAX_ITEMS_PER_ALERT)
    .map((b) => ({
      categoryId: b.categoryId,
      plannedCents: b.plannedCents,
      spentCents: b.spentCents,
    }))

  const nextHistory = monthFlows(context, historyMonths(current, input.firstActivity))
  const nextMonthEstimateCents =
    nextHistory.length === 0
      ? null
      : averageCents(nextHistory.map((h) => totalsOf(h.flows).spentCents))

  return [
    {
      dedupeKey: `close:${closed}`,
      payload: {
        type: 'monthly_close',
        month: closed,
        spentCents: totals.spentCents,
        incomeCents: totals.incomeCents,
        averageSpentCents,
        up,
        down,
        overBudget,
        nextMonthEstimateCents,
      },
    },
  ]
}
