import { CATALOG, type CatalogEntry, type LensAnswer } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { lensHeadline } from './texts.ts'

// Todas as telas reais estão prontas; o texto de tela "soon" é conferido com um catálogo de teste.
const soon = (entry: CatalogEntry): CatalogEntry =>
  entry.id === 'calendario-de-calor' ? { ...entry, status: 'soon' } : entry
const READY = new Map(CATALOG.map((e) => [e.id, e]))
const WITH_SOON = new Map(CATALOG.map((e) => [e.id, soon(e)]))

const answer = (patch: Partial<LensAnswer>): LensAnswer => ({
  match: 'calendario-de-calor',
  coverage: 'exact',
  alternatives: [],
  excluded: null,
  period: null,
  ...patch,
})

describe('lensHeadline', () => {
  it('tela pronta: acha ou aponta a mais perto', () => {
    expect(lensHeadline(answer({}), READY, false)).toBe('Achei: Calendário de calor.')
    expect(lensHeadline(answer({ coverage: 'partial' }), READY, true)).toBe(
      'Não tem exatamente isso. A tela mais perto é Calendário de calor.',
    )
  })

  it('tela "soon": avisa que está em construção', () => {
    expect(lensHeadline(answer({}), WITH_SOON, false)).toBe(
      'A tela certa é Calendário de calor, que ainda está em construção.',
    )
    expect(lensHeadline(answer({ coverage: 'partial' }), WITH_SOON, true)).toBe(
      'A tela mais perto é Calendário de calor, que ainda está em construção.',
    )
  })
})
