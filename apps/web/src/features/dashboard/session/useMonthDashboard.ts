import { toLocalDate, type BudgetRow, type LocalDate, type YearMonth } from '@financas/core'
import { useCallback, useMemo } from 'react'

import { useLoad } from '../../../lib/useLoad.ts'
import { isCardAccount } from '../../card/session/useCardEntries.ts'
import { ok, type LedgerErrorCode, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Reimbursement, Transaction } from '../../ledger/domain/types.ts'
import { useBalances, useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { buildDashboard, dashboardRange, type Dashboard } from '../domain/buildDashboard.ts'

interface Loaded {
  transactions: Transaction[]
  firstActivity: LocalDate | null
  budgets: BudgetRow[]
  reimbursements: Reimbursement[]
  cardTransactions: Transaction[]
}

export type DashboardState =
  | { status: 'loading' }
  | { status: 'error'; error: LedgerErrorCode }
  | { status: 'ready'; dashboard: Dashboard; today: LocalDate }

/**
 * Lê o que o painel do mês precisa (o mês, os meses da média, tetos,
 * reembolsos e os cartões) e deixa o core calcular. `version` força a
 * releitura depois de uma mudança feita no próprio painel.
 */
export function useMonthDashboard(month: YearMonth, version = 0): DashboardState {
  const gateway = useLedgerGateway()
  const data = useLedgerData()
  const balances = useBalances()
  const cardIds = data.accounts
    .filter((a) => a.archivedAt === null && isCardAccount(a))
    .map((a) => a.id)
    .join(',')

  const load = useCallback(async (): Promise<LedgerResult<Loaded>> => {
    const first = await gateway.firstTransactionDate()
    if (!first.ok) return first
    const range = dashboardRange(month, first.value)
    const [transactions, budgets, reimbursements, cardTransactions] = await Promise.all([
      gateway.listTransactionsBetween(range.first, range.until),
      gateway.listBudgets(),
      gateway.listReimbursements(),
      gateway.listAccountTransactions(cardIds === '' ? [] : cardIds.split(',')),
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
  }, [gateway, month, cardIds])

  const { result } = useLoad(`dashboard:${month}:${cardIds}:${String(version)}`, load)

  return useMemo<DashboardState>(() => {
    if (data.status === 'loading' || result === null || balances.status === 'loading') {
      return { status: 'loading' }
    }
    if (!result.ok) return { status: 'error', error: result.error }
    if (balances.status === 'error') return { status: 'error', error: balances.error }
    const today = toLocalDate(new Date())
    try {
      return {
        status: 'ready',
        today,
        dashboard: buildDashboard({
          month,
          today,
          accounts: data.accounts,
          categories: data.categories,
          balances: balances.byAccount,
          ...result.value,
        }),
      }
    } catch {
      // Valor fora do esperado vindo do banco: o core recusa em vez de somar errado.
      return { status: 'error', error: 'unknown' }
    }
  }, [data.status, data.accounts, data.categories, result, balances, month])
}
