import { CATALOG, catalogEntry, type CatalogEntry } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { matchesPath, PATHS } from '../../auth/domain/authStep.ts'
import { hrefForInsight, presetFromParam } from './links.ts'

function entry(id: string): CatalogEntry {
  const found = catalogEntry(id)
  if (found === undefined) throw new Error(`sem entrada ${id}`)
  return found
}

describe('hrefForInsight', () => {
  it('painel com período', () => {
    expect(hrefForInsight(entry('calendario-de-calor'), { periodo: 'year' })).toBe(
      '/paineis?g=calendario-de-calor&periodo=ano',
    )
  })

  it('painel sem filtro ignora o período', () => {
    expect(hrefForInsight(entry('saldo-bancos'), { periodo: 'month' })).toBe(
      '/paineis?g=saldo-bancos',
    )
  })

  it('retrospectiva com datas, só se vierem em ordem', () => {
    expect(hrefForInsight(entry('retro-total'), { de: '2026-01-01', ate: '2026-12-17' })).toBe(
      '/retrospectiva?tela=retro-total&de=2026-01-01&ate=2026-12-17',
    )
    expect(hrefForInsight(entry('retro-total'), { de: '2026-12-17', ate: '2026-01-01' })).toBe(
      '/retrospectiva?tela=retro-total',
    )
  })

  it('tela que já existe usa o caminho dela', () => {
    expect(hrefForInsight(entry('raio-x'))).toBe(PATHS.xray)
  })

  it('lê o período de volta da URL', () => {
    expect(presetFromParam('semana')).toBe('week')
    expect(presetFromParam('tudo')).toBe('all')
    expect(presetFromParam('ontem')).toBeNull()
    expect(presetFromParam(null)).toBeNull()
  })
})

describe('catálogo × rotas do app', () => {
  /** Caminhos de tela logada que existem hoje (o passo ready do authStep). */
  const appPaths = Object.values(PATHS)

  it('toda tela que já existe aponta para uma rota do app', () => {
    for (const e of CATALOG) {
      if (e.place.screen !== 'existing') continue
      const { path } = e.place
      expect(
        appPaths.some((p) => matchesPath(p, path)),
        `${e.id} → ${path}`,
      ).toBe(true)
    }
  })

  it('painéis e retrospectiva caem nas rotas reservadas', () => {
    for (const e of CATALOG) {
      if (e.place.screen === 'existing') continue
      const href = hrefForInsight(e)
      const base = e.place.screen === 'panels' ? PATHS.panels : PATHS.wrapped
      expect(href.startsWith(`${base}?`), e.id).toBe(true)
    }
  })
})
