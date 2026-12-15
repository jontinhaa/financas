import { describe, expect, it } from 'vitest'

import { cashWithDiscount, compareCashOffer } from './cashOffer.ts'

describe('cashWithDiscount', () => {
  it('aplica o desconto em centavos inteiros, meio para cima', () => {
    expect(cashWithDiscount(240000, 800)).toBe(220800)
    expect(cashWithDiscount(1001, 50)).toBe(996)
    expect(cashWithDiscount(999, 50)).toBe(994)
    expect(cashWithDiscount(500, 0)).toBe(500)
  })

  it('recusa desconto fora da faixa', () => {
    expect(() => cashWithDiscount(1000, -1)).toThrow(RangeError)
    expect(() => cashWithDiscount(1000, 10001)).toThrow(RangeError)
    expect(() => cashWithDiscount(1000, 1.5)).toThrow(RangeError)
  })
})

describe('compareCashOffer', () => {
  it('economia, desconto e a taxa embutida no parcelado', () => {
    const offer = compareCashOffer({
      installmentTotalCents: 240000,
      installments: 10,
      cashCents: 220000,
    })
    expect(offer.savingCents).toBe(20000)
    expect(offer.savingBp).toBe(833)
    // 10 parcelas de 240 valem 2.200 hoje a uns 1,6% ao mês.
    expect(offer.monthlyRateBp).toBeGreaterThan(150)
    expect(offer.monthlyRateBp).toBeLessThan(170)
  })

  it('sem desconto, nada de taxa', () => {
    expect(
      compareCashOffer({ installmentTotalCents: 240000, installments: 10, cashCents: 240000 }),
    ).toEqual({
      savingCents: 0,
      savingBp: 0,
      monthlyRateBp: 0,
    })
    // À vista mais caro que o parcelado: também zero.
    expect(
      compareCashOffer({ installmentTotalCents: 100000, installments: 2, cashCents: 110000 })
        .savingCents,
    ).toBe(0)
  })

  it('recusa valores e parcelas inválidos', () => {
    expect(() =>
      compareCashOffer({ installmentTotalCents: 0, installments: 2, cashCents: 1 }),
    ).toThrow(RangeError)
    expect(() =>
      compareCashOffer({ installmentTotalCents: 100, installments: 1, cashCents: 90 }),
    ).toThrow(RangeError)
    expect(() =>
      compareCashOffer({ installmentTotalCents: 100, installments: 49, cashCents: 90 }),
    ).toThrow(RangeError)
  })
})
