import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router'

import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import {
  UnreadAlertsContext,
  type UnreadAlerts,
} from '@financas/app-data/alerts/session/unreadAlerts.ts'

/**
 * Quantos avisos dos vigias ainda não foram lidos (ADR 0009), para o sino do
 * cabeçalho e o cartão do Início. Conta de novo a cada troca de tela: os
 * avisos nascem no servidor a cada 15 minutos, sem a tela saber.
 */
export function UnreadAlertsProvider({ children }: { children: ReactNode }) {
  const gateway = useLedgerGateway()
  const { pathname } = useLocation()
  const load = useCallback(() => gateway.countUnreadAlerts(), [gateway])
  const { result, reload } = useLoad('alerts-unread', load)

  // O useLoad já busca ao montar; daqui em diante, de novo a cada troca de tela.
  const lastPath = useRef(pathname)
  useEffect(() => {
    if (pathname === lastPath.current) return
    lastPath.current = pathname
    reload()
  }, [pathname, reload])

  const value = useMemo<UnreadAlerts>(
    () => ({ count: result?.ok === true ? result.value : null, refresh: reload }),
    [result, reload],
  )
  return <UnreadAlertsContext value={value}>{children}</UnreadAlertsContext>
}
