/** QA do APK: contas refeitas por outro caminho, com centenas de casos sorteados. */
import {
  addDays,
  cardStatements,
  evaluatePlans,
  purchaseImpact,
  installmentSchedule,
  openingDebt,
  statementOf,
  sumCents,
  type CardEntry,
  type InsightRow,
  type PlansInput,
} from '@financas/core'
import { describe, expect, it } from 'vitest'

/** Sorteio com semente: a falha repete igual. */
function dice(seed: number) {
  let s = seed
  return (min: number, max: number) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return min + (s % (max - min + 1))
  }
}

/** Fechamento e vencimento no mesmo dia não existem: o app recusa o cadastro. */
function cycleOf(roll: (min: number, max: number) => number) {
  const closingDay = roll(1, 31)
  const dueDay = roll(1, 30)
  return { closingDay, dueDay: dueDay >= closingDay ? dueDay + 1 : dueDay }
}

describe('QA: cartão', () => {
  it('H1 o que falta em todas as faturas + dívida antiga = o que se deve no cartão', () => {
    const roll = dice(7)
    for (let n = 0; n < 400; n++) {
      const cycle = cycleOf(roll)
      const openingBalanceCents = roll(0, 1) === 0 ? 0 : -roll(100, 90_000)
      const entries: CardEntry[] = []
      for (let i = roll(1, 25); i > 0; i--) {
        const pays = roll(0, 5) === 0
        entries.push({
          occurredOn: addDays('2026-08-01', roll(0, 200)),
          amountCents: pays ? roll(100, 40_000) : -roll(100, 40_000),
          transferId: pays ? 'x' : null,
        })
      }
      const input = { entries, cycle, openingBalanceCents, today: '2026-12-25' }
      const balance = sumCents([openingBalanceCents, ...entries.map((e) => e.amountCents)])
      const left = sumCents([
        openingDebt(input).cents,
        ...cardStatements(input).map((s) => s.remainingCents),
      ])
      expect(left, JSON.stringify(input)).toBe(Math.max(-balance, 0))
    }
  })

  it('H2 parcelas: a soma fecha e cada uma cai numa fatura seguida', () => {
    const roll = dice(11)
    for (let n = 0; n < 600; n++) {
      const cycle = cycleOf(roll)
      const count = roll(2, 24)
      const totalCents = -roll(count, 900_000)
      const purchasedOn = addDays('2026-01-01', roll(0, 730))
      const parcels = installmentSchedule({ purchasedOn, totalCents, count, cycle })
      const label = JSON.stringify({ cycle, count, totalCents, purchasedOn })
      expect(sumCents(parcels.map((p) => p.amountCents)), label).toBe(totalCents)
      const months = parcels.map((p) => statementOf(p.occurredOn, cycle).month)
      expect(new Set(months).size, label).toBe(count)
      expect([...months].sort(), label).toEqual(months)
    }
  })
})

describe('QA: planos', () => {
  const TODAY = '2026-12-25'
  const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
  const build = (
    income: number,
    spent: number,
    opening: number,
    price: number,
    reserve: number,
  ): PlansInput => {
    let id = 0
    const row = (occurredOn: string, amountCents: number): InsightRow => ({
      id: `t${String(++id)}`,
      accountId: 'b',
      categoryId: amountCents > 0 ? 'in' : 'out',
      amountCents,
      occurredOn,
      transferId: null,
      description: `Coisa ${String(id)}`,
      bankDescription: null,
      status: 'confirmed',
      installmentGroupId: null,
      installmentNumber: null,
      installmentCount: null,
    })
    const rows = [...MONTHS, '2026-12'].flatMap((m) => [
      row(`${m}-01`, income),
      row(`${m}-02`, -spent),
    ])
    return {
      insights: {
        today: TODAY,
        firstActivity: '2026-06-01',
        rows,
        accounts: [
          {
            id: 'b',
            name: 'Banco',
            kind: 'checking',
            openingBalanceCents: opening,
            archived: false,
            card: null,
          },
        ],
        categories: [
          { id: 'in', name: 'Entrada', kind: 'income', parentId: null },
          { id: 'out', name: 'Gasto', kind: 'expense', parentId: null },
        ],
        reimbursements: [],
        recurring: [],
        settings: {
          salaryCategoryIds: [],
          smallExpenseMaxCents: 2000,
          savingsYearlyRateBasisPoints: 1450,
          feeCategoryIds: [],
        },
      } as unknown as PlansInput['insights'],
      plans: [
        {
          id: 'p',
          title: 'Mesa',
          kind: 'generic',
          priority: 1,
          price: { cents: price, source: 'typed', asOf: TODAY },
          targetMonth: null,
          targetIsFirm: false,
          tradeInCents: 0,
          savedElsewhereCents: 0,
          depositedCents: 0,
          chosenMonthlyCents: null,
          details: { priceGrowthYearlyBp: 0 },
          offers: [],
        },
      ],
      settings: { reserveMonths: reserve, incomeCents: null, spendingCents: null, state: 'PA' },
    }
  }
  it('I1 à vista, sem custo mensal: o mês é o primeiro em que sobra preço + reserva', () => {
    const roll = dice(3)
    let waited = 0
    for (let n = 0; n < 150; n++) {
      const income = roll(20, 60) * 10_000
      const spent = roll(10, 58) * 10_000
      const opening = roll(0, 100) * 10_000
      const price = roll(8, 150) * 10_000
      const reserve = roll(1, 6)
      const input = build(income, spent, opening, price, reserve)
      const cash = opening + 7 * (income - spent)
      const small = price * 10 <= income
      const need = price + (small ? 0 : reserve * spent)
      // Refeito na mão: o mês corrente já teve entrada e gasto; depois, sobra (renda − gasto) por mês.
      let away: number | null = null
      for (let k = 0; k <= 119 && away === null; k++) {
        const at = (m: number) => cash + m * (income - spent) - need
        let holds = true
        for (let m = k; m <= k + 11; m++) if (at(m) < 0) holds = false
        if (holds) away = k
      }
      const [plan] = evaluatePlans(input).plans
      const label = JSON.stringify({ income, spent, opening, price, reserve, cash })
      if (away !== null && away > 0) waited++
      // Um mês de tolerância na ponta: a janela de 12 meses depois pode incluir mais um.
      const got = plan?.scenarios.likely.monthsAway ?? null
      if (away === null || got === null) expect(got, label).toBe(away)
      else expect(Math.abs(got - away), label).toBeLessThanOrEqual(income < spent ? 1 : 0)
    }
    expect(waited).toBeGreaterThan(20)
  })

  it('I2 "e se eu comprar": no começo do mês, a compra pesa inteira, não some no gasto de sempre', () => {
    // Sobra 1.000 por mês. Falta juntar 5.000 para a mesa; gastar 1.500 hoje atrasa ao menos 1 mês.
    const input = build(300_000, 200_000, 0, 500_000, 3)
    const early = {
      ...input,
      insights: {
        ...input.insights,
        today: '2026-12-02',
        rows: input.insights.rows.filter((r) => r.occurredOn !== '2026-12-02'),
        accounts: input.insights.accounts.map((a) => ({ ...a, openingBalanceCents: 100_000 })),
      },
    }
    const [plan] = purchaseImpact(early, { cents: 150_000, installments: 1, accountId: 'b' })
    expect(plan?.before.month).not.toBeNull()
    expect(plan?.delayMonths, JSON.stringify(plan)).toBeGreaterThanOrEqual(1)
  })
})
