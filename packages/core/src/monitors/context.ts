/**
 * O que vários vigias calculam do mesmo jeito: os mapas de categoria e os
 * fluxos de cada mês, pelas mesmas funções do painel (ADR 0016), para o aviso
 * e o painel nunca discordarem.
 */
import { toFlows, type DashboardRow, type Flow } from '../dashboard/flows.ts'
import type { MonthFlows } from '../dashboard/pace.ts'
import { monthOf, type YearMonth } from '../ledger/month.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import type { MonitorInput } from './types.ts'

export interface MonitorContext {
  kinds: Map<string, TransactionKind>
  parents: Map<string, string | null>
  /** Fluxos de cada mês da janela, já sem transferência e sem reembolso. */
  byMonth: Map<YearMonth, Flow[]>
}

export function toRow(t: DashboardRow): DashboardRow {
  return {
    id: t.id,
    accountId: t.accountId,
    categoryId: t.categoryId,
    amountCents: t.amountCents,
    occurredOn: t.occurredOn,
    transferId: t.transferId,
  }
}

export function monitorContext(
  input: Pick<MonitorInput, 'categories' | 'reimbursements'> & {
    transactions: readonly DashboardRow[]
  },
): MonitorContext {
  const kinds = new Map(input.categories.map((c) => [c.id, c.kind]))
  const parents = new Map(input.categories.map((c) => [c.id, c.parentId]))
  const byMonth = new Map<YearMonth, Flow[]>()
  for (const flow of toFlows(input.transactions.map(toRow), kinds, input.reimbursements)) {
    const key = monthOf(flow.occurredOn)
    const list = byMonth.get(key)
    if (list === undefined) byMonth.set(key, [flow])
    else list.push(flow)
  }
  return { kinds, parents, byMonth }
}

export function monthFlows(context: MonitorContext, months: readonly YearMonth[]): MonthFlows[] {
  return months.map((month) => ({ month, flows: context.byMonth.get(month) ?? [] }))
}
