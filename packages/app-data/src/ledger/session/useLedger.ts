import { balancesByAccount, toLocalDate, type Cents } from '@financas/core'
import { use, useCallback, useMemo } from 'react'

import { useLoad } from '../../lib/useLoad.ts'
import type { LedgerGateway } from '../data/ledgerGateway.ts'
import type { LedgerErrorCode } from '../domain/errors.ts'
import { LedgerDataContext, LedgerGatewayContext, type LedgerData } from './ledgerContext.ts'

export function useLedgerGateway(): LedgerGateway {
  const gateway = use(LedgerGatewayContext)
  if (gateway === null) throw new Error('useLedgerGateway fora do LedgerGatewayProvider')
  return gateway
}

export function useLedgerData(): LedgerData {
  const data = use(LedgerDataContext)
  if (data === null) throw new Error('useLedgerData fora do LedgerDataProvider')
  return data
}

export type BalancesState =
  | { status: 'loading' }
  | { status: 'error'; error: LedgerErrorCode }
  | { status: 'ready'; byAccount: ReadonlyMap<string, Cents> }

/**
 * Saldo de cada conta até hoje, somado pelo core (saldo inicial + lançamentos). Lê os
 * valores de novo a cada tela que monta, então reflete o que acabou de mudar.
 */
export function useBalances(): BalancesState {
  const gateway = useLedgerGateway()
  const { status, accounts } = useLedgerData()
  const today = toLocalDate(new Date())
  const load = useCallback(() => gateway.listAllAmounts(today), [gateway, today])
  const { result } = useLoad(`amounts:${today}`, load)

  return useMemo<BalancesState>(() => {
    if (status === 'loading' || result === null) return { status: 'loading' }
    if (!result.ok) return { status: 'error', error: result.error }
    return { status: 'ready', byAccount: balancesByAccount(accounts, result.value) }
  }, [status, accounts, result])
}
