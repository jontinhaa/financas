/** Escolhas dos avisos: ficam só neste aparelho. */
import { ALERTS_OFF, type AlertSettings } from '@financas/app-data/alerts/planAlerts.ts'
import { useSyncExternalStore } from 'react'

import { prefs } from '../../lib/deviceStorage.ts'

const NAME = 'avisos'

function read(): AlertSettings {
  try {
    const saved: unknown = JSON.parse(prefs.get(NAME) ?? '{}')
    return typeof saved === 'object' ? { ...ALERTS_OFF, ...saved } : ALERTS_OFF
  } catch {
    return ALERTS_OFF
  }
}

let current = read()
const listeners = new Set<() => void>()

export function setAlertSettings(change: Partial<AlertSettings>): void {
  current = { ...current, ...change }
  prefs.set(NAME, JSON.stringify(current))
  for (const listener of listeners) listener()
}

export function useAlertSettings(): AlertSettings {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => current,
  )
}

export const anyAlert = (s: AlertSettings) => s.bills || s.week || s.close || s.daily
