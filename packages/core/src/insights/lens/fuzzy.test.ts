import { describe, expect, it } from 'vitest'

import { closestWord, editDistance, trigramSimilarity } from './fuzzy.ts'

describe('editDistance', () => {
  it('conta troca de letras vizinhas como um erro', () => {
    expect(editDistance('fatrua', 'fatura')).toBe(1)
    expect(editDistance('cotnas', 'contas')).toBe(1)
    expect(editDistance('bnaco', 'banco')).toBe(1)
    expect(editDistance('fatura', 'fatura')).toBe(0)
  })

  it('para cedo quando passa do limite', () => {
    expect(editDistance('fatura', 'calendario', 2)).toBe(3)
  })
})

describe('closestWord', () => {
  const vocabulary = ['fatura', 'contas', 'banco', 'calendario', 'mes', 'dia']

  it('corrige erro de digitação', () => {
    expect(closestWord('fatrua', vocabulary)).toEqual({ word: 'fatura', confidence: 0.8 })
    expect(closestWord('calendairo', vocabulary)?.word).toBe('calendario')
  })

  it('não mexe em palavra curta nem em palavra longe demais', () => {
    expect(closestWord('mez', vocabulary)).toBeNull()
    expect(closestWord('bitcoin', vocabulary)).toBeNull()
  })
})

describe('trigramSimilarity', () => {
  it('vai de 0 a 1', () => {
    expect(trigramSimilarity('fatura', 'fatura')).toBe(1)
    expect(trigramSimilarity('fatura', 'xyz')).toBe(0)
  })
})
