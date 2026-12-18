import { CATALOG, type CatalogEntry } from '@financas/core'

/** Por quanto tempo o cartão do link direto fica marcado. */
export const HIGHLIGHT_MS = 1500

/** Os cartões da aba, na ordem do catálogo. A entrada excluída não aparece. */
export const PANEL_ENTRIES: readonly CatalogEntry[] = CATALOG.filter(
  (e) => e.place.screen === 'panels' && e.status !== 'excluded',
)
