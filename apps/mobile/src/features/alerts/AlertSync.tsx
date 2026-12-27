/** Refaz a agenda de avisos a cada mudança nos dados ou nas escolhas. Não desenha nada. */
import { ALERT_DAYS, planAlerts } from '@financas/app-data/alerts/planAlerts.ts'
import { loadUpcoming } from '@financas/app-data/dashboard/session/useUpcoming.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { ok } from '@financas/app-data/ledger/domain/errors.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { toLocalDate } from '@financas/core'
import { useRouter } from 'expo-router'
import { useCallback, useEffect } from 'react'

import { useValuesHidden } from '../../lib/privacy.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'
import { onAlertOpened, replaceAlerts } from './device.ts'
import { useAlertSettings } from './settings.ts'

export function AlertSync() {
  const router = useRouter()
  const { isDemo } = useSessionMode()
  const settings = useAlertSettings()
  const hidden = useValuesHidden()
  const gateway = useLedgerGateway()
  const { status, accounts } = useLedgerData()
  const today = toLocalDate(new Date())
  const needed = settings.bills && status === 'ready' && !isDemo

  const load = useCallback(
    () =>
      needed
        ? loadUpcoming(gateway, { accounts, today, days: ALERT_DAYS + 3 })
        : Promise.resolve(ok(null)),
    [needed, gateway, accounts, today],
  )
  const { result } = useLoad(`avisos:${String(needed)}:${today}`, load)

  useEffect(() => {
    // Conta inventada não toca o celular de ninguém: na demonstração só existe o teste.
    if (isDemo) return
    // Sem ler as contas (rede, por exemplo), a agenda que já está no aparelho continua valendo.
    if (settings.bills && (result?.ok !== true || result.value === null)) return
    void replaceAlerts(
      planAlerts({
        settings: { ...settings, amounts: settings.amounts && !hidden },
        items: result?.ok === true ? (result.value?.items ?? []) : [],
        now: new Date(),
        today,
      }),
    )
  }, [isDemo, settings, hidden, result, today])

  useEffect(
    () =>
      onAlertOpened((route) => {
        router.push(route)
      }),
    [router],
  )
  return null
}
