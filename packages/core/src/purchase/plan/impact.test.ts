import { describe, expect, it } from 'vitest'

import { ACC } from '../../insights/test-input.ts'
import { purchaseImpact } from './impact.ts'
import { lifeOf, months, plan, SETTINGS } from './testing.ts'
import type { PlansInput } from './types.ts'

const input = (cash: number, cents: number): PlansInput => ({
  insights: lifeOf({ income: months(6, 500000), spending: months(6, 300000), cash }),
  plans: [plan({ id: 'note', title: 'Notebook', cents })],
  settings: SETTINGS,
})

describe('purchaseImpact', () => {
  it('compra à vista atrasa o plano pelo tempo de juntar de novo', () => {
    const [notebook] = purchaseImpact(input(900000, 600000), {
      cents: 400000,
      installments: 1,
      accountId: ACC.bank,
    })
    expect(notebook?.title).toBe('Notebook')
    expect(notebook?.before.month).not.toBeNull()
    expect(notebook?.delayMonths).toBe(2)
  })

  it('no começo do mês a compra não some dentro do gasto de sempre', () => {
    const base = input(700000, 600000)
    const early = {
      ...base,
      insights: {
        ...base.insights,
        today: `${base.insights.today.slice(0, 7)}-02`,
        rows: base.insights.rows.filter((r) => r.occurredOn < base.insights.today.slice(0, 7)),
      },
    }
    const [notebook] = purchaseImpact(early, {
      cents: 250000,
      installments: 1,
      accountId: ACC.bank,
    })
    expect(notebook?.before.month).not.toBeNull()
    expect(notebook?.delayMonths).toBeGreaterThanOrEqual(1)
  })

  it('compra pequena não muda a data', () => {
    const [notebook] = purchaseImpact(input(3000000, 600000), {
      cents: 5000,
      installments: 1,
      accountId: ACC.bank,
    })
    expect(notebook).toMatchObject({ delayMonths: 0, after: { verdict: 'buy_now' } })
  })

  it('parcelada pesa menos no começo, mas nunca adianta', () => {
    const base = input(900000, 600000)
    const cash = purchaseImpact(base, { cents: 400000, installments: 1, accountId: ACC.bank })
    const card = purchaseImpact(base, { cents: 400000, installments: 10, accountId: ACC.card })
    expect(card[0]?.delayMonths).toBeGreaterThanOrEqual(0)
    expect(card[0]?.delayMonths ?? 99).toBeLessThanOrEqual(cash[0]?.delayMonths ?? 0)
  })

  it('plano sem preço fica de fora', () => {
    const base = input(900000, 600000)
    const impact = purchaseImpact(
      { ...base, plans: [plan({ id: 'x' })] },
      { cents: 1000, installments: 1, accountId: ACC.bank },
    )
    expect(impact).toEqual([])
  })
})
