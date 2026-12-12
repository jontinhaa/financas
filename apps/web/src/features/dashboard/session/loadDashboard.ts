import { balancesByAccount, type BudgetRow, type LocalDate, type YearMonth } from '@financas/core'

import { isCardAccount } from '../../card/session/useCardEntries.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Category, Reimbursement, Transaction } from '../../ledger/domain/types.ts'
import { buildDashboard, dashboardRange, type Dashboard } from '../domain/buildDashboard.ts'

/** O que o painel do mês lê do banco (com a RLS da pessoa). */
export interface DashboardData {
  transactions: Transaction[]
  firstActivity: LocalDate | null
  budgets: BudgetRow[]
  reimbursements: Reimbursement[]
  cardTransactions: Transaction[]
}

/** Lê o mês, os meses da média, tetos, reembolsos e os cartões. */
export async function loadDashboardData(
  gateway: LedgerGateway,
  month: YearMonth,
  cardIds: readonly string[],
): Promise<LedgerResult<DashboardData>> {
  const first = await gateway.firstTransactionDate()
  if (!first.ok) return first
  const range = dashboardRange(month, first.value)
  const [transactions, budgets, reimbursements, cardTransactions] = await Promise.all([
    gateway.listTransactionsBetween(range.first, range.until),
    gateway.listBudgets(),
    gateway.listReimbursements(),
    gateway.listAccountTransactions([...cardIds]),
  ])
  if (!transactions.ok) return transactions
  if (!budgets.ok) return budgets
  if (!reimbursements.ok) return reimbursements
  if (!cardTransactions.ok) return cardTransactions
  return ok({
    transactions: transactions.value,
    firstActivity: first.value,
    budgets: budgets.value,
    reimbursements: reimbursements.value,
    cardTransactions: cardTransactions.value,
  })
}

/**
 * O painel do mês inteiro, fora do React: o Financin usa para a previsão e
 * para puxar assunto (ADR 0023). O cálculo é o mesmo do painel (core).
 */
export async function loadDashboard(
  gateway: LedgerGateway,
  input: {
    month: YearMonth
    today: LocalDate
    accounts: readonly Account[]
    categories: readonly Category[]
  },
): Promise<LedgerResult<Dashboard>> {
  const cardIds = input.accounts
    .filter((a) => a.archivedAt === null && isCardAccount(a))
    .map((a) => a.id)
  const [loaded, amounts] = await Promise.all([
    loadDashboardData(gateway, input.month, cardIds),
    gateway.listAllAmounts(),
  ])
  if (!loaded.ok) return loaded
  if (!amounts.ok) return amounts
  try {
    return ok(
      buildDashboard({
        ...input,
        balances: balancesByAccount(input.accounts, amounts.value),
        ...loaded.value,
      }),
    )
  } catch {
    // Valor fora do esperado vindo do banco: o core recusa em vez de somar errado.
    return { ok: false, error: 'unknown' }
  }
}
