/**
 * Contrato entre o catálogo (core) e as telas: tudo que o catálogo diz que
 * está pronto tem componente, e nada fica para trás como "em breve".
 */
import { CATALOG, WRAPPED_SCREEN_IDS } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { SCREEN_ACCENT } from '../../wrapped/domain/wrappedView.ts'
import { PANEL_ENTRIES } from './panelEntries.ts'
import { PANEL_COMPONENTS } from './panelRegistry.ts'

describe('catálogo x telas', () => {
  it('todo painel pronto tem componente, e todo componente está no catálogo', () => {
    for (const entry of PANEL_ENTRIES) {
      expect(entry.status, entry.id).toBe('ready')
      expect(PANEL_COMPONENTS[entry.id], entry.id).toBeDefined()
    }
    const ids = new Set(PANEL_ENTRIES.map((e) => e.id))
    for (const id of Object.keys(PANEL_COMPONENTS)) expect(ids.has(id), id).toBe(true)
  })

  it('nenhuma entrada de painel ou retrospectiva ficou como "em breve"', () => {
    const left = CATALOG.filter((e) => e.place.screen !== 'existing' && e.status === 'soon')
    expect(left.map((e) => e.id)).toEqual([])
  })

  it('toda tela da retrospectiva tem cor e entrada pronta no catálogo', () => {
    for (const id of WRAPPED_SCREEN_IDS) {
      expect(SCREEN_ACCENT[id], id).toMatch(/^var\(--chart-/)
      expect(CATALOG.find((e) => e.id === id)?.status, id).toBe('ready')
    }
  })

  it('a entrada excluída continua fora da aba', () => {
    expect(PANEL_ENTRIES.some((e) => e.id === 'horario-do-dia')).toBe(false)
  })
})
