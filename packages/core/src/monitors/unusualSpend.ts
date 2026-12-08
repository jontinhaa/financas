/**
 * Onça: gasto fora do padrão da categoria (ADR 0009). Um gasto recente maior
 * que o dobro da média por lançamento daquela categoria nos meses da média
 * (os mesmos 3 meses do painel).
 *
 * Para não falar à toa: precisa de histórico (pelo menos 4 outros gastos na
 * categoria) e de uma diferença que importe (R$ 30). O valor é o que conta no
 * painel, já sem a parte que alguém vai devolver. O próprio gasto nunca entra
 * na média com que é comparado (nos dias 1 a 7, ele pode ser do mês anterior,
 * que já é histórico).
 */
import { averageCents, toFlows } from '../dashboard/flows.ts'
import { historyMonths } from '../dashboard/history.ts'
import { monthOf } from '../ledger/month.ts'
import type { Cents } from '../money.ts'
import { toRow, type MonitorContext } from './context.ts'
import type { UnusualSpendPayload } from './payload.ts'
import { recentFrom } from './schedule.ts'
import type { MonitorInput } from './types.ts'

export const UNUSUAL_MULTIPLIER = 2
export const UNUSUAL_MIN_HISTORY = 4
export const UNUSUAL_MIN_DIFF_CENTS = 3000

export interface UnusualSpendFinding {
  dedupeKey: string
  payload: UnusualSpendPayload
}

export function unusualSpends(input: MonitorInput, context: MonitorContext): UnusualSpendFinding[] {
  const today = input.now.date
  const recent = recentFrom(today)
  const historySet = new Set<string>(historyMonths(monthOf(today), input.firstActivity))

  const pastByCategory = new Map<string, { id: string; cents: Cents }[]>()
  for (const t of input.transactions) {
    if (t.transferId !== null || t.categoryId === null) continue
    if (!historySet.has(monthOf(t.occurredOn))) continue
    const [flow] = toFlows([toRow(t)], context.kinds, input.reimbursements)
    if (flow?.kind !== 'expense' || flow.cents <= 0) continue
    const entry = { id: t.id, cents: flow.cents }
    const list = pastByCategory.get(t.categoryId)
    if (list === undefined) pastByCategory.set(t.categoryId, [entry])
    else list.push(entry)
  }

  const findings: UnusualSpendFinding[] = []
  for (const t of input.transactions) {
    if (t.amountCents >= 0 || t.transferId !== null || t.categoryId === null) continue
    if (t.occurredOn < recent || t.occurredOn > today) continue
    const [flow] = toFlows([toRow(t)], context.kinds, input.reimbursements)
    if (flow?.kind !== 'expense' || flow.cents <= 0) continue
    const past = (pastByCategory.get(t.categoryId) ?? []).filter((p) => p.id !== t.id)
    if (past.length < UNUSUAL_MIN_HISTORY) continue
    const typical = averageCents(past.map((p) => p.cents))
    if (typical <= 0) continue
    if (flow.cents <= typical * UNUSUAL_MULTIPLIER) continue
    if (flow.cents - typical < UNUSUAL_MIN_DIFF_CENTS) continue
    findings.push({
      dedupeKey: `unusual:${t.id}`,
      payload: {
        type: 'unusual_spend',
        transactionId: t.id,
        categoryId: t.categoryId,
        occurredOn: t.occurredOn,
        amountCents: flow.cents,
        typicalCents: typical,
      },
    })
  }
  return findings.sort((a, b) => a.dedupeKey.localeCompare(b.dedupeKey))
}
