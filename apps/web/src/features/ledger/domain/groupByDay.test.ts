import { describe, expect, it } from 'vitest'

import { groupByDay } from './groupByDay.ts'

describe('groupByDay', () => {
  it('junta os itens seguidos do mesmo dia, sem reordenar', () => {
    const groups = groupByDay([
      { id: 1, occurredOn: '2026-12-07' },
      { id: 2, occurredOn: '2026-12-07' },
      { id: 3, occurredOn: '2026-12-05' },
    ])
    expect(groups.map((g) => [g.date, g.items.map((i) => i.id)])).toEqual([
      ['2026-12-07', [1, 2]],
      ['2026-12-05', [3]],
    ])
  })

  it('lista vazia dá nenhum grupo', () => {
    expect(groupByDay([])).toEqual([])
  })
})
