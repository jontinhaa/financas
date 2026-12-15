/**
 * Fechamento do mês (ADR 0028): lê o mês que fechou, os meses da média, os
 * tetos, os reembolsos, as metas e o que já foi decidido, e monta a leitura e
 * as sugestões pelo core. Nada aqui grava.
 */
import {
  closingTargetMonth,
  expenseCountByCategory,
  historyMonths,
  monthClosing,
  monthOf,
  monthRange,
  shiftMonth,
  suggestBudgets,
  suggestFocus,
  toFlows,
  type BudgetSuggestion,
  type FocusSuggestion,
  type Flow,
  type LocalDate,
  type MonthClosing,
  type TransactionKind,
  type YearMonth,
} from '@financas/core'

import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Category, Goal, GoalAllocation, MonthFocus } from '../../ledger/domain/types.ts'

/** Do dia 1 ao 10 o Início lembra do fechamento. */
export const CLOSING_REMINDER_LAST_DAY = 10
/** Meses fechados na média dos tetos sugeridos. */
const BUDGET_MONTHS = 3

export interface ClosingView {
  /** O mês que fechou. */
  closed: YearMonth
  /** O mês que o fechamento prepara. */
  target: YearMonth
  /** O mês que fechou tem lançamento. */
  hasActivity: boolean
  closing: MonthClosing
  budgetSuggestions: BudgetSuggestion[]
  focusSuggestion: FocusSuggestion | null
  /** Vezes de gasto por categoria no mês que fechou (a filha conta na mãe). */
  lastCounts: Map<string, number>
  goals: Goal[]
  allocation: GoalAllocation | null
  focus: MonthFocus | null
}

/** O mês a fechar: o pedido na URL, se já acabou; senão o mês passado. */
export function closedMonthOf(requested: string | null, today: LocalDate): YearMonth {
  const current = monthOf(today)
  if (requested !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) && requested < current) {
    return requested
  }
  return shiftMonth(current, -1)
}

export async function loadClosing(
  gateway: LedgerGateway,
  input: { closed: YearMonth; categories: readonly Category[] },
): Promise<LedgerResult<ClosingView>> {
  const { closed, categories } = input
  const target = closingTargetMonth(closed)
  const first = await gateway.firstTransactionDate()
  if (!first.ok) return first
  const history = historyMonths(closed, first.value)
  const start = history[0] ?? closed

  const [transactions, budgets, reimbursements, goals, allocation, focus] = await Promise.all([
    gateway.listTransactionsBetween(monthRange(start).first, monthRange(closed).nextFirst),
    gateway.listBudgets(),
    gateway.listReimbursements(),
    gateway.listGoals(),
    gateway.getGoalAllocation(target),
    gateway.getMonthFocus(target),
  ])
  if (!transactions.ok) return transactions
  if (!budgets.ok) return budgets
  if (!reimbursements.ok) return reimbursements
  if (!goals.ok) return goals
  if (!allocation.ok) return allocation
  if (!focus.ok) return focus

  try {
    const kinds = new Map<string, TransactionKind>(categories.map((c) => [c.id, c.kind]))
    const parents = new Map<string, string | null>(categories.map((c) => [c.id, c.parentId]))
    const byMonth = new Map<YearMonth, Flow[]>()
    for (const flow of toFlows(transactions.value, kinds, reimbursements.value)) {
      const key = monthOf(flow.occurredOn)
      const list = byMonth.get(key)
      if (list === undefined) byMonth.set(key, [flow])
      else list.push(flow)
    }
    const flows = byMonth.get(closed) ?? []
    const historyFlows = history.map((month) => ({ month, flows: byMonth.get(month) ?? [] }))
    const closing = monthClosing({
      month: closed,
      flows,
      history: historyFlows,
      budgets: budgets.value,
      parents,
    })
    const closedMonths = [...historyFlows, { month: closed, flows }].slice(-BUDGET_MONTHS)
    // Vezes contadas pelos lançamentos, como o Pirarucu: reembolso não desconta.
    const lastCounts = expenseCountByCategory(
      transactions.value.filter((t) => monthOf(t.occurredOn) === closed),
      parents,
    )
    return ok({
      closed,
      target,
      hasActivity: flows.length > 0,
      closing,
      budgetSuggestions: suggestBudgets(target, closedMonths, budgets.value, parents),
      focusSuggestion: suggestFocus(closing, lastCounts, parents),
      lastCounts,
      goals: goals.value,
      allocation: allocation.value,
      focus: focus.value,
    })
  } catch {
    // Valor fora do esperado vindo do banco: o core recusa em vez de somar errado.
    return { ok: false, error: 'unknown' }
  }
}
