import { describe, expect, it } from 'vitest'

import { mergeInsightSettings } from './insightSettings.ts'

const categories = [
  { id: 'sal', name: 'Salário' },
  { id: 'fee', name: 'Juros e tarifas do cartão' },
  { id: 'bonus', name: 'Bônus' },
]

describe('mergeInsightSettings', () => {
  it('sem nada guardado, valem os padrões com as categorias pelo nome', () => {
    expect(mergeInsightSettings(categories, null)).toEqual({
      salaryCategoryIds: ['sal'],
      smallExpenseMaxCents: 2000,
      savingsYearlyRateBasisPoints: 1450,
      feeCategoryIds: ['fee'],
    })
  })

  it('o que a pessoa trocou vale por cima, campo a campo', () => {
    const merged = mergeInsightSettings(categories, {
      salaryCategoryIds: ['sal', 'bonus'],
      savingsYearlyRateBasisPoints: 1000,
    })
    expect(merged.salaryCategoryIds).toEqual(['sal', 'bonus'])
    expect(merged.savingsYearlyRateBasisPoints).toBe(1000)
    expect(merged.smallExpenseMaxCents).toBe(2000)
    expect(merged.feeCategoryIds).toEqual(['fee'])
  })

  it('categoria apagada e valor estranho voltam para o padrão', () => {
    const merged = mergeInsightSettings(categories, {
      salaryCategoryIds: ['sumiu', 7],
      feeCategoryIds: 'fee',
      smallExpenseMaxCents: 12.5,
      savingsYearlyRateBasisPoints: -1,
    })
    expect(merged.salaryCategoryIds).toEqual(['sal'])
    expect(merged.feeCategoryIds).toEqual(['fee'])
    expect(merged.smallExpenseMaxCents).toBe(2000)
    expect(merged.savingsYearlyRateBasisPoints).toBe(1450)
  })

  it('recusa taxa e gastinho acima do teto, aceita zero', () => {
    const high = mergeInsightSettings(categories, {
      savingsYearlyRateBasisPoints: 10_001,
      smallExpenseMaxCents: 100_001,
    })
    expect(high.savingsYearlyRateBasisPoints).toBe(1450)
    expect(high.smallExpenseMaxCents).toBe(2000)
    const zero = mergeInsightSettings(categories, {
      savingsYearlyRateBasisPoints: 0,
      smallExpenseMaxCents: 0,
    })
    expect(zero.savingsYearlyRateBasisPoints).toBe(0)
    expect(zero.smallExpenseMaxCents).toBe(0)
  })

  it('lixo no lugar do objeto não quebra', () => {
    expect(mergeInsightSettings(categories, 'x').salaryCategoryIds).toEqual(['sal'])
    expect(mergeInsightSettings(categories, [1, 2]).smallExpenseMaxCents).toBe(2000)
  })

  it('lista vazia guardada é escolha da pessoa e fica vazia', () => {
    const merged = mergeInsightSettings(categories, { salaryCategoryIds: [], feeCategoryIds: [] })
    expect(merged.salaryCategoryIds).toEqual([])
    expect(merged.feeCategoryIds).toEqual([])
  })
})
