import { toLocalDate, type LocalDate, type YearMonth } from '@financas/core'
import { useCallback, useMemo } from 'react'

import { useLoad } from '../../../lib/useLoad.ts'
import { isCardAccount } from '../../card/session/useCardEntries.ts'
import type { LedgerErrorCode } from '../../ledger/domain/errors.ts'
import { useBalances, useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { buildDashboard, type Dashboard } from '../domain/buildDashboard.ts'
import { loadDashboardData } from './loadDashboard.ts'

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

  const load = useCallback(
    () => loadDashboardData(gateway, month, cardIds === '' ? [] : cardIds.split(',')),
    [gateway, month, cardIds],
  )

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
