import { describe, expect, it } from 'vitest'

import { categoryComparison, incomeBySource } from './comparison.ts'
import type { Flow } from './flows.ts'

const flow = (kind: Flow['kind'], categoryId: string | null, cents: number): Flow => ({
  occurredOn: '2026-12-05',
  accountId: 'conta',
  categoryId,
  kind,
  cents,
})

const parents = new Map<string, string | null>([
  ['casa', null],
  ['luz', 'casa'],
  ['lazer', null],
  ['salario', null],
  ['freela', null],
])

describe('categoryComparison', () => {
  it('compara com a média dos meses anteriores pela categoria de cima', () => {
    const items = categoryComparison({
      flows: [flow('expense', 'luz', 20000), flow('expense', 'casa', 10000)],
      history: [
        {
          month: '2026-10',
          flows: [flow('expense', 'casa', 20000), flow('expense', 'lazer', 6000)],
        },
        { month: '2026-11', flows: [flow('expense', 'casa', 25000)] },
      ],
      parents,
    })
    expect(items).toEqual([
      { categoryId: 'casa', currentCents: 30000, averageCents: 22500, diffCents: 7500 },
      { categoryId: 'lazer', currentCents: 0, averageCents: 3000, diffCents: -3000 },
    ])
  })

  it('sem histórico a média é zero e gasto sem categoria aparece como null', () => {
    const items = categoryComparison({ flows: [flow('expense', null, 500)], history: [], parents })
    expect(items).toEqual([
      { categoryId: null, currentCents: 500, averageCents: 0, diffCents: 500 },
    ])
  })
})

describe('incomeBySource', () => {
  it('agrupa as receitas por origem, da maior para a menor', () => {
    const sources = incomeBySource(
      [
        flow('income', 'freela', 80000),
        flow('income', 'salario', 500000),
        flow('income', 'freela', 20000),
        flow('expense', 'casa', 1000),
      ],
      parents,
    )
    expect(sources).toEqual([
      { categoryId: 'salario', cents: 500000 },
      { categoryId: 'freela', cents: 100000 },
    ])
  })

  it('deixa de fora a origem que ficou zerada ou negativa', () => {
    expect(
      incomeBySource([flow('income', 'freela', 100), flow('income', 'freela', -100)], parents),
    ).toEqual([])
  })
})
