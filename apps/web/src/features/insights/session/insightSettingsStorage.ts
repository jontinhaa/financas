/**
 * Onde os ajustes dos painéis moram: só neste aparelho (ADR 0035). Guarda só
 * ids de categoria e números, nada de nome ou valor de lançamento. Perder o
 * que foi guardado só volta os padrões.
 */
import type { InsightCategory, InsightSettings } from '@financas/core'

import {
  mergeInsightSettings,
  type StoredInsightSettings,
} from '@financas/app-data/insights/domain/insightSettings.ts'

const KEY = 'financas:paineis-ajustes'

// Quem mostra os painéis assina para recalcular quando os ajustes mudam.
const listeners = new Set<() => void>()

export function subscribeInsightSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function changed(): void {
  for (const listener of listeners) listener()
}

/** O texto guardado, como está (serve de retrato para o useSyncExternalStore). */
export function readStoredInsightSettingsText(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

function parse(text: string | null): unknown {
  if (text === null) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function readStored(): unknown {
  return parse(readStoredInsightSettingsText())
}

/** Os ajustes de um texto guardado: padrões com o que a pessoa trocou por cima. */
export function insightSettingsFrom(
  categories: readonly Pick<InsightCategory, 'id' | 'name'>[],
  text: string | null,
): InsightSettings {
  return mergeInsightSettings(categories, parse(text))
}

/** Os ajustes que valem agora. */
export function readInsightSettings(
  categories: readonly Pick<InsightCategory, 'id' | 'name'>[],
): InsightSettings {
  return mergeInsightSettings(categories, readStored())
}

/** Guarda as trocas da pessoa, por cima das que já estavam. */
export function saveInsightSettings(change: StoredInsightSettings): void {
  try {
    const current = readStored()
    const base = typeof current === 'object' && current !== null ? current : {}
    localStorage.setItem(KEY, JSON.stringify({ ...base, ...change }))
  } catch {
    // Sem storage (aba privada cheia): vale o padrão até a próxima vez.
  }
  changed()
}

/** Volta tudo para os padrões. */
export function resetInsightSettings(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nada guardado para apagar.
  }
  changed()
}
