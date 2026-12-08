/**
 * Resumo do mês para o /mes do bot (ADR 0018): as mesmas contas do painel
 * (ADR 0016), num formato curto. Transferência não conta, reembolso a
 * receber sai do gasto, estorno desconta.
 */
import { monthOf, type YearMonth } from '../ledger/month.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import { sumCents, type Cents } from '../money.ts'
import {
  budgetProgress,
  effectiveBudgets,
  spendingByCategory,
  type BudgetProgress,
  type BudgetRow,
} from './budget.ts'
import { toFlows, totalsOf, type DashboardRow, type ReimbursementLink } from './flows.ts'

/** Quantas categorias o resumo cita. */
export const SUMMARY_TOP_CATEGORIES = 3

export interface MonthSummaryInput {
  month: YearMonth
  /** Pode trazer outros meses: só os do mês entram. */
  transactions: readonly DashboardRow[]
  categories: readonly { id: string; kind: TransactionKind; parentId: string | null }[]
  budgets: readonly BudgetRow[]
  reimbursements: readonly ReimbursementLink[]
}

export interface MonthSummary {
  month: YearMonth
  spentCents: Cents
  incomeCents: Cents
  /** Receita menos gasto. */
  resultCents: Cents
  /** Categorias de primeiro nível com mais gasto (subcategorias somadas na mãe). */
  topCategories: { categoryId: string; spentCents: Cents }[]
  /** Gasto sem categoria (ainda na fila, por exemplo). */
  uncategorizedCents: Cents
  /** Tetos a 80% ou mais, do mais apertado para o mais folgado. */
  budgetAlerts: BudgetProgress[]
}

export function monthSummary(input: MonthSummaryInput): MonthSummary {
  const kinds = new Map(input.categories.map((c) => [c.id, c.kind]))
  const parents = new Map(input.categories.map((c) => [c.id, c.parentId]))
  const rows = input.transactions.filter((t) => monthOf(t.occurredOn) === input.month)
  const flows = toFlows(rows, kinds, input.reimbursements)
  const totals = totalsOf(flows)

  const spent = spendingByCategory(flows, parents)
  const topCategories = [...spent]
    .filter(([id, cents]) => (parents.get(id) ?? null) === null && cents > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, SUMMARY_TOP_CATEGORIES)
    .map(([categoryId, spentCents]) => ({ categoryId, spentCents }))

  const uncategorizedCents = sumCents(
    flows.filter((f) => f.kind === 'expense' && f.categoryId === null).map((f) => f.cents),
  )

  const budgetAlerts = budgetProgress(effectiveBudgets(input.month, input.budgets), spent).filter(
    (b) => b.level !== 'ok',
  )

  return {
    month: input.month,
    spentCents: totals.spentCents,
    incomeCents: totals.incomeCents,
    resultCents: sumCents([totals.incomeCents, -totals.spentCents]),
    topCategories,
    uncategorizedCents,
    budgetAlerts,
  }
}
