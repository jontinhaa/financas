import { describe, expect, it } from 'vitest'

import type { MonthFlows } from '../dashboard/pace.ts'
import {
  installmentEndings,
  simulatePurchase,
  type SimulationCard,
  type SimulationEntry,
  type SimulationInput,
} from './simulate.ts'

// Dados inventados. Cartão fecha dia 3 e vence dia 10: compra em 15/12 cai
// na fatura de janeiro.
const CHECKING = 'conta'
const CARD = 'inter'
const TODAY = '2026-12-15'

const entry = (
  occurredOn: string,
  amountCents: number,
  extra: Partial<SimulationEntry> = {},
): SimulationEntry => ({
  occurredOn,
  amountCents,
  transferId: null,
  installmentGroupId: null,
  ...extra,
})

/** Gasto médio no cartão sem parcela: R$ 900 por mês nos meses do histórico. */
const baseline = ['2026-09-20', '2026-10-20', '2026-11-20'].map((d) => entry(d, -90000))

/** TV em 5x de R$ 250: a última parcela cai na fatura de março. */
const tv = ['2026-10-15', '2026-11-15', '2026-12-15', '2027-01-15', '2027-02-15'].map((d) =>
  entry(d, -25000, { installmentGroupId: 'tv', description: 'TV' }),
)

const payments = [
  entry('2026-10-10', 90000, { transferId: 'p1' }),
  entry('2026-11-10', 115000, { transferId: 'p2' }),
  entry('2026-12-10', 115000, { transferId: 'p3' }),
]

function card(extra: Partial<SimulationCard> = {}): SimulationCard {
  return {
    id: CARD,
    cycle: { closingDay: 3, dueDay: 10 },
    openingBalanceCents: 0,
    limitCents: null,
    entries: [...baseline, ...tv, ...payments],
    ...extra,
  }
}

/** Três meses com receita e gasto fora do cartão. */
function history(incomeCents: number, spentCents: number): MonthFlows[] {
  return ['2026-09', '2026-10', '2026-11'].map((month) => ({
    month,
    flows: [
      {
        occurredOn: `${month}-05`,
        accountId: CHECKING,
        categoryId: null,
        kind: 'income',
        cents: incomeCents,
      },
      {
        occurredOn: `${month}-06`,
        accountId: CHECKING,
        categoryId: null,
        kind: 'expense',
        cents: spentCents,
      },
      // Gasto no cartão não entra na média de fora do cartão: chega pela fatura.
      {
        occurredOn: `${month}-20`,
        accountId: CARD,
        categoryId: null,
        kind: 'expense',
        cents: 90000,
      },
    ],
  }))
}

function input(extra: Partial<SimulationInput> = {}): SimulationInput {
  return {
    plan: { totalCents: 240000, installments: 10, purchasedOn: TODAY },
    source: { kind: 'card', cardId: CARD },
    cards: [card()],
    history: history(500000, 330000),
    today: TODAY,
    ...extra,
  }
}

describe('simulatePurchase', () => {
  it('aperta quando a folga de algum mês fica abaixo de 10% da receita', () => {
    const sim = simulatePurchase(input())
    // Folga de janeiro: 5.000 − 3.300 − (250 da TV + 900 de média) − 240 = 310.
    expect(sim.verdict).toBe('tight')
    expect(sim.reason).toBeNull()
    expect(sim.installmentCents).toBe(24000)
    expect(sim.months).toHaveLength(10)
    expect(sim.months[0]).toMatchObject({
      month: '2027-01',
      billCents: 115000,
      purchaseCents: 24000,
      slackCents: 31000,
    })
    expect(sim.months[3]?.billCents).toBe(90000)
    expect(sim.minSlackCents).toBe(31000)
    expect(sim.tightestMonth).toBe('2027-01')
    expect(sim.averageIncomeCents).toBe(500000)
  })

  it('sugere esperar até a parcela da TV acabar', () => {
    const sim = simulatePurchase(input())
    // A TV acaba em março; começando em abril, a folga vai a 560 (11%).
    expect(sim.wait).toEqual({ months: 3, firstMonth: '2027-04', minSlackCents: 56000 })
    expect(sim.endings).toEqual([
      { groupId: 'tv', cardId: CARD, description: 'TV', monthlyCents: 25000, lastMonth: '2027-03' },
    ])
  })

  it('cabe com folga quando sobra pelo menos 10% da receita em todo mês', () => {
    const sim = simulatePurchase(input({ history: history(600000, 330000) }))
    expect(sim.verdict).toBe('fits')
    expect(sim.minSlackCents).toBe(131000)
    expect(sim.wait).toBeNull()
  })

  it('não cabe pela folga quando algum mês fica no vermelho', () => {
    const sim = simulatePurchase(
      input({ plan: { totalCents: 1200000, installments: 10, purchasedOn: TODAY } }),
    )
    expect(sim.verdict).toBe('no_fit')
    expect(sim.reason).toBe('slack')
    expect(sim.minSlackCents).toBe(-65000)
    // Mesmo depois da TV, a parcela de 1.200 não cabe: nada de "se esperar".
    expect(sim.wait).toBeNull()
  })

  it('não cabe quando passa do limite livre, mesmo com folga', () => {
    // Usado: 2.700 da média + 1.250 da TV − 3.200 pagos = 750. Livre: 2.250.
    const sim = simulatePurchase(
      input({ cards: [card({ limitCents: 300000 })], history: history(900000, 100000) }),
    )
    expect(sim.availableLimitCents).toBe(225000)
    expect(sim.verdict).toBe('no_fit')
    expect(sim.reason).toBe('limit')
  })

  it('sem receita no histórico, olha só o limite', () => {
    const noIncome = history(0, 100000)
    expect(simulatePurchase(input({ history: noIncome })).verdict).toBe('unknown')
    const sim = simulatePurchase(
      input({ history: noIncome, cards: [card({ limitCents: 1000000 })] }),
    )
    expect(sim.verdict).toBe('limit_only')
    expect(sim.minSlackCents).toBeNull()
    expect(sim.months[0]?.slackCents).toBeNull()
  })

  it('sem histórico nenhum também não fala de folga', () => {
    expect(simulatePurchase(input({ history: [] })).verdict).toBe('unknown')
  })

  it('à vista no cartão cai inteira na fatura da compra', () => {
    const sim = simulatePurchase(
      input({ plan: { totalCents: 30000, installments: 1, purchasedOn: TODAY } }),
    )
    expect(sim.months).toMatchObject([
      { month: '2027-01', billCents: 115000, purchaseCents: 30000, slackCents: 25000 },
    ])
  })

  it('à vista na conta pesa no mês da compra, com as faturas que vencem nele', () => {
    const sim = simulatePurchase(
      input({
        source: { kind: 'cash' },
        plan: { totalCents: 100000, installments: 1, purchasedOn: TODAY },
      }),
    )
    // Fatura de dezembro: 250 da TV + 900 de 20/11 = 1.150.
    expect(sim.months).toMatchObject([
      { month: '2026-12', billCents: 0, purchaseCents: 100000, slackCents: -45000 },
    ])
    expect(sim.verdict).toBe('no_fit')
    expect(sim.availableLimitCents).toBeNull()
  })

  it('à vista neste mês, a folga sai da previsão do mês, não da média (ADR 0055)', () => {
    const cash = {
      source: { kind: 'cash' as const },
      plan: { totalCents: 30000, installments: 1, purchasedOn: TODAY },
    }
    const sim = simulatePurchase(
      input({ ...cash, current: { incomeCents: 520000, projectedCents: 238410 } }),
    )
    expect(sim.months).toEqual([
      {
        month: '2026-12',
        billCents: 0,
        purchaseCents: 30000,
        slackCents: 520000 - 238410 - 30000,
        parts: { basis: 'month', incomeCents: 520000, spentCents: 238410, billsCents: 0 },
      },
    ])
    // Dia 5, salário por cair: vale a receita de costume.
    const early = simulatePurchase(
      input({ ...cash, current: { incomeCents: 0, projectedCents: 238410 } }),
    )
    expect(early.months[0]?.parts?.incomeCents).toBe(500000)
  })

  it('as parcelas da folga refazem a folga, mês a mês', () => {
    for (const m of simulatePurchase(input()).months) {
      const p = m.parts
      expect(
        p === null ? null : p.incomeCents - p.spentCents - p.billsCents - m.purchaseCents,
      ).toBe(m.slackCents)
    }
  })

  it('as faturas de todos os cartões pesam na folga', () => {
    const other: SimulationCard = {
      id: 'nubank',
      cycle: { closingDay: 25, dueDay: 5 },
      openingBalanceCents: 0,
      limitCents: null,
      entries: [entry('2026-12-20', -20000, { installmentGroupId: 'sofa' })],
    }
    const alone = simulatePurchase(input())
    const both = simulatePurchase(input({ cards: [card(), other] }))
    // A parcela do sofá cai na fatura de janeiro do outro cartão.
    expect(both.months[0]?.slackCents).toBe((alone.months[0]?.slackCents ?? 0) - 20000)
  })

  describe('parcelas que o banco ainda não trouxe', () => {
    // Celular em 10x de R$ 500: só a 2ª parcela (fatura de janeiro) está gravada.
    const phone = entry('2026-12-10', -50000, {
      installmentGroupId: 'celular',
      installmentNumber: 2,
      installmentCount: 10,
      description: 'Celular',
    })
    const cards = [card({ entries: [phone], limitCents: 500000 })]

    it('contam nas faturas seguintes e mudam o veredito', () => {
      // Sobra 500 por mês; sem as 8 parcelas que faltam, a TV "caberia com folga".
      const sim = simulatePurchase(input({ cards, history: history(500000, 430000) }))
      expect(sim.months.map((m) => m.billCents)).toEqual([
        50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 0,
      ])
      expect(sim.months[1]?.slackCents).toBe(500000 - 430000 - 50000 - 24000)
      expect(sim.verdict).toBe('no_fit')
    })

    it('prendem limite: 500 gravados mais 4.000 que faltam', () => {
      const sim = simulatePurchase(input({ cards, history: history(900000, 100000) }))
      expect(sim.availableLimitCents).toBe(50000)
      expect(sim.reason).toBe('limit')
    })

    it('a compra acaba na última parcela, não na última gravada', () => {
      expect(installmentEndings(cards, TODAY)).toEqual([
        {
          groupId: 'celular',
          cardId: CARD,
          description: 'Celular',
          monthlyCents: 50000,
          lastMonth: '2027-09',
        },
      ])
    })
  })

  it('recusa valor, parcelas e cartão fora da faixa', () => {
    const plan = { totalCents: 240000, installments: 10, purchasedOn: TODAY }
    expect(() => simulatePurchase(input({ plan: { ...plan, totalCents: 0 } }))).toThrow(RangeError)
    expect(() => simulatePurchase(input({ plan: { ...plan, installments: 49 } }))).toThrow(
      RangeError,
    )
    expect(() => simulatePurchase(input({ plan: { ...plan, installments: 0 } }))).toThrow(
      RangeError,
    )
    expect(() =>
      simulatePurchase(input({ plan: { ...plan, totalCents: 5, installments: 10 } })),
    ).toThrow(RangeError)
    expect(() => simulatePurchase(input({ source: { kind: 'card', cardId: 'outro' } }))).toThrow(
      RangeError,
    )
  })
})

describe('installmentEndings', () => {
  it('ignora parcelas que já acabaram e transferências', () => {
    const old = entry('2026-05-15', -10000, { installmentGroupId: 'velha' })
    const endings = installmentEndings([card({ entries: [...tv, old, ...payments] })], TODAY)
    expect(endings.map((e) => e.groupId)).toEqual(['tv'])
  })
})
