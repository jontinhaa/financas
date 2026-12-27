import { describe, expect, it } from 'vitest'

import { growthBpOf, planCost, priceAfter } from './costs.ts'
import { fixedInstallment } from './payment.ts'

const context = { state: 'PA', today: '2026-12-15' }

describe('planCost', () => {
  it('carro no Pará: cada linha com a conta e a marca de suposição', () => {
    const cost = planCost({ kind: 'car', details: {} }, 6000000, context)
    const line = Object.fromEntries(cost.lines.map((l) => [l.id, l.cents]))
    expect(line).toEqual({
      vehicle_tax: 12500, // 2,5% de 60.000 ÷ 12
      licensing: 2401, // 288,08 ÷ 12
      insurance: 20000, // 4% ÷ 12
      fuel: 43636, // 800 km ÷ 11 × 6,00
      maintenance: 17500, // 3,5% ÷ 12
      depreciation: 50000, // 10% ÷ 12, fora do caixa
    })
    expect(cost.monthlyCashCents).toBe(96037)
    expect(cost.monthlyTotalCents).toBe(146037)
    expect(cost.upfrontCents).toBe(6000000)
    expect(cost.firstYearCents).toBe(6000000 + 96037 * 12)
    expect(cost.lines.every((l) => l.basis === 'assumption' && l.note !== '')).toBe(true)
    expect(cost.notIncluded).toContain('Transferência e vistoria no Detran')
  })

  it('o que a pessoa corrige vale, inclusive zero, e perde a marca de suposição', () => {
    const cost = planCost(
      { kind: 'car', details: { costs: { insurance: 0, fuel: 30000, replaced: 25000 } } },
      6000000,
      context,
    )
    expect(cost.lines.find((l) => l.id === 'insurance')).toMatchObject({ cents: 0, basis: 'user' })
    expect(cost.lines.find((l) => l.id === 'replaced')).toMatchObject({ cents: -25000 })
    expect(cost.monthlyCashCents).toBe(12500 + 2401 + 0 + 30000 + 17500 - 25000)
  })

  it('carro com mais de 15 anos não paga IPVA no Pará', () => {
    const tax = (modelYear: number) =>
      planCost({ kind: 'car', details: { modelYear } }, 2000000, context).lines.find(
        (l) => l.id === 'vehicle_tax',
      )?.cents
    expect(tax(2010)).toBe(0)
    expect(tax(2011)).toBe(4167)
  })

  it('viagem leva folga de imprevisto; eletrônico é só o preço', () => {
    expect(planCost({ kind: 'trip', details: {} }, 500000, context).upfrontCents).toBe(550000)
    expect(planCost({ kind: 'electronics', details: {} }, 500000, context)).toMatchObject({
      upfrontCents: 500000,
      monthlyCashCents: 0,
      lines: [],
    })
  })
})

describe('preço no tempo e parcela', () => {
  it('sobe pela taxa do ano; usado de ano certo não sobe', () => {
    expect(priceAfter(100000, 600, 12)).toBe(106000)
    expect(priceAfter(100000, 600, 0)).toBe(100000)
    expect(growthBpOf('car', { condition: 'used' })).toBe(0)
    expect(growthBpOf('car', {})).toBe(400)
    expect(growthBpOf('car', { condition: 'used', priceGrowthYearlyBp: 250 })).toBe(250)
  })

  it('parcela fixa: 10.000 a 1% em 12x = 888,49', () => {
    expect(fixedInstallment(1000000, 100, 12)).toBe(88849)
    expect(fixedInstallment(120000, 0, 12)).toBe(10000)
    expect(fixedInstallment(0, 100, 12)).toBe(0)
    expect(() => fixedInstallment(1000, 100, 0)).toThrow(RangeError)
  })
})
