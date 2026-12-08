import { useCallback, useMemo, type ReactNode } from 'react'

import { useLoad } from '../../../lib/useLoad.ts'
import type { LedgerGateway } from '../data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../domain/errors.ts'
import type { Account, Category } from '../domain/types.ts'
import { LedgerDataContext, LedgerGatewayContext, type LedgerData } from './ledgerContext.ts'
import { useLedgerGateway } from './useLedger.ts'

export function LedgerGatewayProvider({
  gateway,
  children,
}: {
  gateway: LedgerGateway
  children: ReactNode
}) {
  return <LedgerGatewayContext value={gateway}>{children}</LedgerGatewayContext>
}

const EMPTY: never[] = []

export function LedgerDataProvider({ children }: { children: ReactNode }) {
  const gateway = useLedgerGateway()
  const load = useCallback(async (): Promise<
    LedgerResult<{ accounts: Account[]; categories: Category[] }>
  > => {
    const [accounts, categories] = await Promise.all([
      gateway.listAccounts(),
      gateway.listCategories(),
    ])
    if (!accounts.ok) return accounts
    if (!categories.ok) return categories
    return ok({ accounts: accounts.value, categories: categories.value })
  }, [gateway])
  const { result, reload } = useLoad('ledger', load)

  const value = useMemo<LedgerData>(() => {
    if (result === null) {
      return { status: 'loading', error: null, accounts: EMPTY, categories: EMPTY, reload }
    }
    if (!result.ok) {
      return { status: 'error', error: result.error, accounts: EMPTY, categories: EMPTY, reload }
    }
    return { status: 'ready', error: null, ...result.value, reload }
  }, [result, reload])

  return <LedgerDataContext value={value}>{children}</LedgerDataContext>
}
