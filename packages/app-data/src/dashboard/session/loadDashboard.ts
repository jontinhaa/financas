import {
  balancesByAccount,
  monthOf,
  type BudgetRow,
  type LocalDate,
  type MonthCommitments,
  type YearMonth,
} from '@financas/core'

import { isCardAccount } from '../../card/session/useCardEntries.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Category, Reimbursement, Transaction } from '../../ledger/domain/types.ts'
import { buildDashboard, dashboardRange, type Dashboard } from '../domain/buildDashboard.ts'
import { loadCommitments } from './loadCommitments.ts'

/** O que o painel do mês lê do banco (com a RLS da pessoa). */
export interface DashboardData {
  transactions: Transaction[]
  firstActivity: LocalDate | null
  budgets: BudgetRow[]
  reimbursements: Reimbursement[]
  cardTransactions: Transaction[]
  /** As contas conhecidas; null fora do mês corrente, que não tem previsão. */
  commitments: MonthCommitments | null
}

/** Lê o mês, os meses da média, tetos, reembolsos e os cartões. */
export async function loadDashboardData(
  gateway: LedgerGateway,
  { month, today, accounts }: { month: YearMonth; today: LocalDate; accounts: readonly Account[] },
): Promise<LedgerResult<DashboardData>> {
  const cardIds = accounts.filter((a) => a.archivedAt === null && isCardAccount(a)).map((a) => a.id)
  const first = await gateway.firstTransactionDate()
  if (!first.ok) return first
  const range = dashboardRange(month, first.value)
  const [transactions, budgets, reimbursements, cardTransactions, commitments] = await Promise.all([
    gateway.listTransactionsBetween(range.first, range.until),
    gateway.listBudgets(),
    gateway.listReimbursements(),
    gateway.listAccountTransactions(cardIds),
    month === monthOf(today) ? loadCommitments(gateway, { accounts, today }) : ok(null),
  ])
  if (!transactions.ok) return transactions
  if (!budgets.ok) return budgets
  if (!reimbursements.ok) return reimbursements
  if (!cardTransactions.ok) return cardTransactions
  if (!commitments.ok) return commitments
  return ok({
    transactions: transactions.value,
    firstActivity: first.value,
    budgets: budgets.value,
    reimbursements: reimbursements.value,
    cardTransactions: cardTransactions.value,
    commitments: commitments.value,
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
  const [loaded, amounts] = await Promise.all([
    loadDashboardData(gateway, input),
    gateway.listAllAmounts(input.today),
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
