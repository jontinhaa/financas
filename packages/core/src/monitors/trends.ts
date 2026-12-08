/**
 * Arara: como foi a quinzena (ADR 0009). No dia 16, compara o gasto dos dias
 * 1 a 15 de cada categoria com o dos mesmos dias nos meses da média, pelo
 * mesmo categoryComparison do painel (categoria de cima, subcategoria somada).
 *
 * Só fala das categorias que aceleraram de verdade: 30% ou mais acima da média
 * e pelo menos R$ 50 a mais. Sem nenhuma, fica quieta. No dia 1 quem fala é o
 * fechamento do mês, para os dois não repetirem a mesma coisa.
 */
import { categoryComparison } from '../dashboard/comparison.ts'
import type { Flow } from '../dashboard/flows.ts'
import { historyMonths } from '../dashboard/history.ts'
import { monthOf } from '../ledger/month.ts'
import { monthFlows, type MonitorContext } from './context.ts'
import { MAX_ITEMS_PER_ALERT, type TrendsPayload } from './payload.ts'
import { isScheduledDue } from './schedule.ts'
import type { MonitorInput, MonitorRule } from './types.ts'

export const TRENDS_DAY = 16
export const TRENDS_MIN_PERCENT = 130
export const TRENDS_MIN_DIFF_CENTS = 5000

export interface TrendsFinding {
  dedupeKey: string
  payload: TrendsPayload
}

const untilDay = TRENDS_DAY - 1
const firstHalf = (flows: readonly Flow[]) =>
  flows.filter((f) => Number(f.occurredOn.slice(8, 10)) <= untilDay)

export function trends(
  input: MonitorInput,
  context: MonitorContext,
  rule: MonitorRule,
): TrendsFinding[] {
  if (!isScheduledDue(input.now, TRENDS_DAY, rule.localTime)) return []
  const month = monthOf(input.now.date)
  const history = monthFlows(context, historyMonths(month, input.firstActivity)).map((h) => ({
    month: h.month,
    flows: firstHalf(h.flows),
  }))
  if (history.length === 0) return []

  const items = categoryComparison({
    flows: firstHalf(context.byMonth.get(month) ?? []),
    history,
    parents: context.parents,
  })
    .filter(
      (c): c is typeof c & { categoryId: string } =>
        c.categoryId !== null &&
        c.averageCents > 0 &&
        c.diffCents >= TRENDS_MIN_DIFF_CENTS &&
        c.currentCents * 100 >= c.averageCents * TRENDS_MIN_PERCENT,
    )
    .sort((a, b) => b.diffCents - a.diffCents || a.categoryId.localeCompare(b.categoryId))
    .slice(0, MAX_ITEMS_PER_ALERT)
  if (items.length === 0) return []

  return [
    {
      dedupeKey: `trends:${month}`,
      payload: {
        type: 'trends',
        month,
        untilDay,
        items: items.map((c) => ({
          categoryId: c.categoryId,
          currentCents: c.currentCents,
          averageCents: c.averageCents,
        })),
      },
    },
  ]
}
