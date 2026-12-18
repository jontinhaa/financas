import { useCallback, useMemo, useRef, type ReactNode } from 'react'

import { useLoad } from '../../../lib/useLoad.ts'
import type { LedgerGateway } from '../data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../domain/errors.ts'
import type { Account, Category, Tag } from '../domain/types.ts'
import { LedgerDataContext, LedgerGatewayContext, type LedgerData } from './ledgerContext.ts'
import { trackLedgerWrites } from './ledgerWrites.ts'
import { useLedgerGateway } from './useLedger.ts'

export function LedgerGatewayProvider({
  gateway,
  children,
}: {
  gateway: LedgerGateway
  children: ReactNode
}) {
  const tracked = useMemo(() => trackLedgerWrites(gateway), [gateway])
  return <LedgerGatewayContext value={tracked}>{children}</LedgerGatewayContext>
}

const EMPTY: never[] = []

interface LedgerLists {
  accounts: Account[]
  categories: Category[]
  tags: Tag[]
}

export function LedgerDataProvider({ children }: { children: ReactNode }) {
  const gateway = useLedgerGateway()
  /**
   * Último carregamento que deu certo. Se uma recarga (depois de criar uma
   * tag, por exemplo) falhar, a tela segue com ele em vez de trocar o
   * formulário aberto pela tela de erro. O erro só aparece na primeira carga.
   */
  const lastGood = useRef<LedgerLists | null>(null)
  const load = useCallback(async (): Promise<LedgerResult<LedgerLists>> => {
    const [accounts, categories, tags] = await Promise.all([
      gateway.listAccounts(),
      gateway.listCategories(),
      gateway.listTags(),
    ])
    const fallback = lastGood.current
    if (!accounts.ok) return fallback === null ? accounts : ok(fallback)
    if (!categories.ok) return fallback === null ? categories : ok(fallback)
    if (!tags.ok) return fallback === null ? tags : ok(fallback)
    lastGood.current = { accounts: accounts.value, categories: categories.value, tags: tags.value }
    return ok(lastGood.current)
  }, [gateway])
  const { result, reload } = useLoad('ledger', load)

  const value = useMemo<LedgerData>(() => {
    if (result === null) {
      return {
        status: 'loading',
        error: null,
        accounts: EMPTY,
        categories: EMPTY,
        tags: EMPTY,
        reload,
      }
    }
    if (!result.ok) {
      return {
        status: 'error',
        error: result.error,
        accounts: EMPTY,
        categories: EMPTY,
        tags: EMPTY,
        reload,
      }
    }
    return { status: 'ready', error: null, ...result.value, reload }
  }, [result, reload])

  return <LedgerDataContext value={value}>{children}</LedgerDataContext>
}
