import { describe, expect, it } from 'vitest'

import { progressPercent, sharesOf } from './shares.ts'

describe('sharesOf', () => {
  it('fecha em 100 no caso que somava 102', () => {
    // 45,4 + 15,7 + 14,6 + 9,47 + 7,5 + 7,47
    const parts = [4540, 1562, 1454, 947, 750, 747]
    const shares = sharesOf(parts, 10000)
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100)
    expect(shares[3]).toBe(9)
  })

  it('soma 100 com partes sorteadas, cada uma a menos de 1 ponto do valor cheio', () => {
    let seed = 7
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
    for (let round = 0; round < 500; round++) {
      const parts = Array.from({ length: 2 + (next() % 7) }, () => 1 + (next() % 90000))
      const total = parts.reduce((a, b) => a + b, 0)
      const shares = sharesOf(parts, total)
      expect(shares.reduce((a, b) => a + b, 0)).toBe(100)
      parts.forEach((p, i) => {
        expect(Math.abs((shares[i] ?? 0) - (p * 100) / total)).toBeLessThan(1)
      })
    }
  })

  it('total zero dá zeros', () => {
    expect(sharesOf([0, 0], 0)).toEqual([0, 0])
  })
})

describe('progressPercent', () => {
  it.each([
    [125000, 300000, 42],
    [299999, 300000, 99],
    [300000, 300000, 100],
    [1, 300000, 1],
    [0, 300000, 0],
    [330000, 300000, 110],
  ])('%i de %i é %i%%', (done, target, percent) => {
    expect(progressPercent(done, target)).toBe(percent)
  })
})
