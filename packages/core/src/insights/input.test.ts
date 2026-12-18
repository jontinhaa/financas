import { describe, expect, it } from 'vitest'

import { categoryIdsByName, defaultInsightSettings, INSIGHT_DEFAULTS } from './input.ts'

const categories = [
  { id: 'c1', name: 'Salário' },
  { id: 'c2', name: 'Mercado' },
  { id: 'c3', name: 'juros e tarifas do cartao' },
  { id: 'c4', name: 'SALARIO' },
]

describe('defaultInsightSettings', () => {
  it('acha as categorias pelo nome, sem acento nem maiúscula', () => {
    expect(defaultInsightSettings(categories)).toEqual({
      salaryCategoryIds: ['c1', 'c4'],
      smallExpenseMaxCents: 2000,
      savingsYearlyRateBasisPoints: 1450,
      feeCategoryIds: ['c3'],
    })
  })

  it('sem a categoria, a lista fica vazia (nada de id fixo)', () => {
    const settings = defaultInsightSettings([{ id: 'x', name: 'Mercado' }])
    expect(settings.salaryCategoryIds).toEqual([])
    expect(settings.feeCategoryIds).toEqual([])
  })

  it('os padrões são centavos e pontos-base inteiros', () => {
    expect(Number.isInteger(INSIGHT_DEFAULTS.smallExpenseMaxCents)).toBe(true)
    expect(Number.isInteger(INSIGHT_DEFAULTS.savingsYearlyRateBasisPoints)).toBe(true)
  })

  it('nome que só contém o outro não conta', () => {
    expect(categoryIdsByName([{ id: 'a', name: 'Salário extra' }], 'Salário')).toEqual([])
  })
})
