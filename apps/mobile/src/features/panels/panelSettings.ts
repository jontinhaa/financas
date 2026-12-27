/** Os ajustes dos painéis ficam no aparelho: só limites, taxa e ids de categoria. */
import type { StoredInsightSettings } from '@financas/app-data/insights/domain/insightSettings.ts'
import { useSyncExternalStore } from 'react'

import { prefs } from '../../lib/deviceStorage.ts'

const NAME = 'paineis'
const listeners = new Set<() => void>()
let current: StoredInsightSettings | null = null

function read(): StoredInsightSettings {
  if (current !== null) return current
  let stored: unknown = null
  try {
    stored = JSON.parse(prefs.get(NAME) ?? 'null')
  } catch {
    // Estragado: valem os padrões. mergeInsightSettings confere campo a campo.
  }
  current = typeof stored === 'object' && stored !== null ? stored : {}
  return current
}

function write(next: StoredInsightSettings): void {
  current = next
  prefs.set(NAME, JSON.stringify(next))
  for (const listener of listeners) listener()
}

export function usePanelSettings() {
  const settings = useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, read)
  return [settings, write] as const
}
