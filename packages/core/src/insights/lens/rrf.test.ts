import { describe, expect, it } from 'vitest'

import { RRF_K, rrf } from './rrf.ts'

describe('rrf', () => {
  it('usa k = 60 e soma 1 / (k + posição), como no JusBot', () => {
    expect(RRF_K).toBe(60)
    // a: 1/61 + 1/63; b: 1/62 + 1/61; c: 1/63 + 1/62
    expect(
      rrf([
        ['a', 'b', 'c'],
        ['b', 'c', 'a'],
      ]),
    ).toEqual(['b', 'a', 'c'])
  })

  it('item de uma lista só ainda entra, atrás dos que aparecem nas duas', () => {
    expect(
      rrf([
        ['a', 'b'],
        ['b', 'x'],
      ]),
    ).toEqual(['b', 'a', 'x'])
  })

  it('ignora repetição dentro da mesma lista e lista vazia', () => {
    expect(rrf([['a', 'a', 'b'], []])).toEqual(['a', 'b'])
    expect(rrf([])).toEqual([])
  })
})
