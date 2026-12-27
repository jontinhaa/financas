import type { MonitorSetting } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { MONITOR_KEYS } from '@financas/core'
import { useCallback } from 'react'

/** Os vigias na ordem do catálogo, e se dá para mandar ao Telegram. */
export function useWatchers() {
  const gateway = useLedgerGateway()
  const load = useCallback(async () => {
    const [monitors, telegram] = await Promise.all([
      gateway.listMonitors(),
      gateway.getTelegramLink(),
    ])
    if (!monitors.ok) return monitors
    const sorted: MonitorSetting[] = [...monitors.value].sort(
      (a, b) => MONITOR_KEYS.indexOf(a.monitorKey) - MONITOR_KEYS.indexOf(b.monitorKey),
    )
    // Sem saber do Telegram, a escolha dele some: os vigias continuam valendo.
    const linked = telegram.ok && telegram.value.state === 'linked'
    return { ok: true as const, value: { monitors: sorted, linked } }
  }, [gateway])
  return useLoad('vigias', load)
}
