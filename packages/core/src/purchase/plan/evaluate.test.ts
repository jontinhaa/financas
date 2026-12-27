import { describe, expect, it } from 'vitest'

import { ACC, CAT, ACCOUNTS, row, transfer } from '../../insights/test-input.ts'
import type { InsightAccount } from '../../insights/input.ts'
import type { Cents } from '../../money.ts'
import { evaluatePlans, MAX_RECOMMENDED_WAIT } from './evaluate.ts'
import { lifeOf, months, plan, SETTINGS, TODAY, type Life } from './testing.ts'
import type { PlanEvaluation, PlanInput, PlanSettings, Reason } from './types.ts'

const steady = (income: Cents, spending: Cents, cash: Cents, extra: Partial<Life> = {}): Life => ({
  income: months(6, income),
  spending: months(6, spending),
  cash,
  ...extra,
})

const evaluate = (life: Life, plans: PlanInput[], settings: Partial<PlanSettings> = {}) =>
  evaluatePlans({ insights: lifeOf(life), plans, settings: { ...SETTINGS, ...settings } })

function one(life: Life, input: PlanInput, settings: Partial<PlanSettings> = {}): PlanEvaluation {
  const [result] = evaluate(life, [input], settings).plans
  if (result === undefined) throw new Error('sem resultado')
  return result
}

const codes = (p: PlanEvaluation) => p.reasons.map((r) => r.code)
const reason = <C extends Reason['code']>(p: PlanEvaluation, code: C) =>
  p.reasons.find((r): r is Extract<Reason, { code: C }> => r.code === code)

const cardWith = (extra: Partial<InsightAccount>): InsightAccount[] =>
  ACCOUNTS.map((a) => (a.id === ACC.card ? { ...a, ...extra } : a))

describe('a recomendação', () => {
  it('pode comprar agora: paga, a reserva fica de pé e um mês ruim não derruba', () => {
    // Sobra 800 por mês; 20.000 − 5.000 = 15.000, e a reserva é 6.600.
    const p = one(steady(300000, 220000, 2000000), plan({ cents: 500000 }))
    expect(p.verdict).toBe('buy_now')
    expect(p.scenarios.likely).toMatchObject({ today: true, monthsAway: 0, neededCents: 500000 })
    expect(reason(p, 'reserve_kept')).toEqual({
      code: 'reserve_kept',
      leftCents: 1500000,
      months: 3,
    })
  })

  it('espera: a data é o primeiro mês em que paga e a reserva continua inteira', () => {
    // 1.000 hoje, sobra 800 por mês, precisa de 2.400 + 6.600 = 9.000:
    // faltam 8.000, dez meses cheios depois de dezembro.
    const p = one(steady(300000, 220000, 100000), plan({ cents: 240000 }))
    expect(p.verdict).toBe('wait')
    expect(p.month).toBe('2027-10')
    // Apertado: só 1 mês de reserva (2.200). Faltam 3.600: cinco meses.
    expect(p.scenarios.tight.month).toBe('2027-05')
    expect(reason(p, 'reserve_gap')).toEqual({
      code: 'reserve_gap',
      haveCents: -140000,
      needCents: 660000,
      months: 3,
    })
  })

  it('compra pequena não espera a reserva', () => {
    // 200 é menos de 10% de 3.000, e há 600 na conta.
    const p = one(steady(300000, 220000, 60000), plan({ title: 'Fone', cents: 20000 }))
    expect(p.verdict).toBe('buy_now')
    expect(codes(p)).toEqual(['small_purchase'])
  })

  it('mas pequena ou não, não compra com dinheiro que não existe', () => {
    const p = one(steady(300000, 220000, 5000), plan({ title: 'Fone', cents: 20000 }))
    expect(p.verdict).toBe('wait')
  })

  it('o custo de manter derruba o carro mesmo com o preço na mão', () => {
    // 10.000 na conta cobrem a compra, mas sobram só 800 por mês.
    const p = one(
      steady(300000, 220000, 6000000),
      plan({ title: 'Carro', kind: 'car', cents: 4000000 }),
    )
    expect(p.verdict).toBe('not_recommended')
    expect(p.month).toBeNull()
    const cost = reason(p, 'monthly_cost')
    expect(cost?.slackCents).toBe(80000)
    expect(cost?.costCents).toBeGreaterThan(80000)
    expect(cost?.keepCents).toBe(30000)
  })

  it('quem gasta mais do que ganha recebe o motivo, e não uma data', () => {
    const p = one(steady(200000, 230000, 50000), plan({ cents: 150000 }))
    expect(p.verdict).toBe('not_recommended')
    expect(codes(p)[0]).toBe('no_surplus')
    expect(p.levers.some((l) => l.type === 'lump_sum')).toBe(false)
  })

  it('mas quem tem muito guardado pode gastar uma parte, mesmo sem sobra no mês', () => {
    const p = one(steady(200000, 230000, 5000000), plan({ cents: 150000 }))
    expect(p.verdict).toBe('buy_now')
  })

  it('preço que sobe mais que a economia: só esperar não resolve', () => {
    // Terreno de 100.000 sobe 6% ao ano (uns 500 por mês); sobram 200.
    const p = one(
      steady(500000, 480000, 1000000),
      plan({ title: 'Terreno', kind: 'property', cents: 10000000 }),
    )
    expect(p.verdict).toBe('not_recommended')
    expect(reason(p, 'price_outruns_saving')?.savingCents).toBe(20000)
  })

  it('data marcada que não dá vira "mais barato", com o teto e o mês', () => {
    const trip = plan({
      title: 'Viagem',
      kind: 'trip',
      cents: 800000,
      targetMonth: '2027-02',
      targetIsFirm: true,
    })
    const p = one(steady(400000, 300000, 1400000), trip)
    expect(p.verdict).toBe('cheaper')
    expect(p.cheaper?.month).toBe('2027-02')
    expect(codes(p)[0]).toBe('misses_target')
    // O teto é honesto: por esse preço, dá na data.
    const cheaper = one(steady(400000, 300000, 1400000), {
      ...trip,
      price: { cents: p.cheaper?.cents ?? 0, source: 'typed', asOf: TODAY },
    })
    expect(cheaper.verdict).toBe('wait')
    expect((cheaper.month ?? '9999-12') <= '2027-02').toBe(true)
  })

  it('data de desejo não muda a resposta, só avisa', () => {
    const p = one(steady(300000, 220000, 100000), plan({ cents: 240000, targetMonth: '2027-03' }))
    expect(p.verdict).toBe('wait')
    expect(reason(p, 'misses_target')).toEqual({
      code: 'misses_target',
      target: '2027-03',
      month: '2027-10',
    })
  })

  it('longe demais não é "espera"', () => {
    const p = one(steady(300000, 280000, 100000), plan({ cents: 1000000 }))
    expect(p.scenarios.likely.monthsAway).toBeGreaterThan(MAX_RECOMMENDED_WAIT)
    expect(p.verdict).toBe('not_recommended')
    expect(codes(p)).toContain('too_far')
  })
})

describe('quando falta dado', () => {
  it('sem preço, pergunta e já diz até quanto cabe', () => {
    const p = one(steady(800000, 350000, 3000000), plan({ title: 'Carro', kind: 'car' }))
    expect(p.verdict).toBe('need_data')
    expect(p.questions[0]).toMatchObject({ id: 'price', required: true })
    expect(p.questions[0]?.help?.url).toBe('https://veiculos.fipe.org.br/')
    expect(p.cost).toBeNull()
    expect(p.comfortable?.nowCents).toBeGreaterThan(0)
    expect(p.comfortable?.in12MonthsCents).toBeGreaterThan(p.comfortable?.nowCents ?? 0)
  })

  it('sem mês fechado, pergunta renda e gasto; com as respostas, responde', () => {
    const empty: Life = { income: [], spending: [], cash: 900000 }
    const p = one(empty, plan({ cents: 200000 }))
    expect(p.verdict).toBe('need_data')
    expect(p.questions.filter((q) => q.required).map((q) => q.id)).toEqual(['income', 'spending'])

    const told = one(empty, plan({ cents: 200000 }), { incomeCents: 300000, spendingCents: 200000 })
    expect(told.verdict).toBe('buy_now')
    // Nunca alta: são números ditos, não medidos.
    expect(told.confidence.level).toBe('medium')
  })

  it('histórico curto: 1 mês dá resposta, mas com cuidado e confiança baixa', () => {
    const p = one({ income: [300000], spending: [200000], cash: 850000 }, plan({ cents: 200000 }))
    expect(p.verdict).toBe('buy_careful')
    expect(p.confidence).toEqual({ level: 'low', issues: [{ code: 'short_history', months: 1 }] })
    expect(codes(p)).toContain('bad_month_breaks')
  })

  it('o primeiro mês que começou pela metade fica fora da média', () => {
    const insights = lifeOf(steady(300000, 200000, 500000))
    const late = [row('2026-05-28', -900000, { categoryId: CAT.food }), ...insights.rows]
    const result = evaluatePlans({
      insights: { ...insights, rows: late, firstActivity: '2026-05-28' },
      plans: [],
      settings: SETTINGS,
    })
    expect(result.summary).toMatchObject({ spendingCents: 200000, historyMonths: 6 })
  })

  it('preço velho, app parado e separado que não existe derrubam a confiança', () => {
    const input = plan({ cents: 100000, depositedCents: 9000000 })
    const p = one(steady(300000, 200000, 2000000), {
      ...input,
      price: { cents: 100000, source: 'typed', asOf: '2026-08-01' },
    })
    expect(p.confidence.issues.map((i) => i.code)).toEqual(['stale_price', 'saved_exceeds_cash'])
    expect(p.confidence.level).toBe('low')
    const stopped = one(
      steady(300000, 200000, 2000000, { monthDone: false }),
      plan({ cents: 100000 }),
    )
    expect(stopped.confidence.issues.map((i) => i.code)).toEqual(['stale_data'])
  })
})

describe('renda que varia', () => {
  it('irregular: pede 6 meses de reserva e separa os cenários', () => {
    const life: Life = {
      income: [0, 600000, 100000, 450000, 0, 500000],
      spending: months(6, 200000),
      cash: 500000,
    }
    const result = evaluate(life, [plan({ cents: 300000 })])
    expect(result.summary).toMatchObject({ reserveMonths: 6, reserveCents: 1200000 })
    const [p] = result.plans
    expect(p?.confidence.issues).toContainEqual({ code: 'irregular_income' })
    expect(p?.scenarios.likely.month).not.toBeNull()
    // Com a renda do mês fraco, não sobra nada: não há data para prometer.
    expect(p?.scenarios.conservative.month).toBeNull()
  })

  it('um 13º não vira renda de todo mês', () => {
    const life = steady(300000, 200000, 0)
    const bonus = { ...life, income: [300000, 300000, 300000, 300000, 300000, 600000] }
    expect(evaluate(bonus, []).summary.incomeCents).toBe(300000)
  })

  it('emprego novo: usa a renda nova, e o conservador lembra da antiga', () => {
    const life: Life = {
      income: [150000, 150000, 150000, 150000, 300000, 300000],
      spending: months(6, 120000),
      cash: 200000,
    }
    const p = one(life, plan({ cents: 300000 }))
    expect(reason(p, 'income_shift')).toEqual({
      code: 'income_shift',
      fromCents: 150000,
      toCents: 300000,
    })
    expect((p.scenarios.conservative.month ?? '9999-12') > (p.scenarios.likely.month ?? '')).toBe(
      true,
    )
  })
})

describe('cartão', () => {
  it('a dívida do cartão, inclusive a de antes do app, sai do dinheiro livre', () => {
    const accounts = cardWith({ openingBalanceCents: -300000 })
    const clean = evaluate(steady(300000, 200000, 1000000), []).summary.cashCents
    const owing = evaluate(steady(300000, 200000, 1000000, { accounts }), []).summary.cashCents
    expect(clean - owing).toBe(300000)
  })

  it('fatura vencida vem antes de qualquer compra', () => {
    // Compra de 10/11, fatura fechou 25/11 e venceu 01/12 sem pagamento.
    const extraRows = [row('2026-11-10', -100000, { accountId: ACC.card, categoryId: CAT.food })]
    const life = steady(300000, 200000, 5000000, { extraRows })
    const p = one(life, plan({ cents: 100000 }))
    expect(p.verdict).toBe('wait')
    expect(p.scenarios.likely.today).toBe(false)
    expect(p.reasons[0]).toEqual({ code: 'overdue_card', cents: 100000 })

    const paid = one(
      {
        ...life,
        extraRows: [...extraRows, ...transfer('2026-12-01', 100000, ACC.bank, ACC.card, 'pg')],
      },
      plan({ cents: 100000 }),
    )
    expect(paid.verdict).toBe('buy_now')
  })

  it('cartão estourado aparece, e o parcelado fica bloqueado pelo limite', () => {
    const extraRows = [row('2026-12-05', -150000, { accountId: ACC.card, categoryId: CAT.food })]
    const accounts = cardWith({ card: { closingDay: 25, dueDay: 1, limitCents: 100000 } })
    const p = one(steady(300000, 200000, 100000, { extraRows, accounts }), plan({ cents: 240000 }))
    expect(reason(p, 'card_over_limit')).toEqual({ code: 'card_over_limit', cents: 50000 })
    expect(p.payments.find((o) => o.mode === 'card')).toMatchObject({
      blockedBy: 'limit',
      month: null,
    })
  })

  it('parcelas que o banco ainda não trouxe atrasam a data', () => {
    const phone = row('2026-12-05', -60000, {
      accountId: ACC.card,
      categoryId: CAT.fun,
      installmentGroupId: 'g1',
      installmentNumber: 1,
      installmentCount: 6,
    })
    const free = one(steady(300000, 200000, 700000), plan({ cents: 300000 }))
    const tied = one(
      steady(300000, 200000, 700000, { extraRows: [phone] }),
      plan({ cents: 300000 }),
    )
    // Hoje 7.000 − 600 = 6.400; precisa de 9.000. Janeiro junta 1.000, e de
    // fevereiro a junho a parcela de 600 deixa só 400: chega em maio.
    expect(free.month).toBe('2027-02')
    expect(tied.month).toBe('2027-05')
  })

  it('lançamento com data futura não é dinheiro na conta nem gasto de hoje', () => {
    const extraRows = [
      row('2027-03-01', 900000, { categoryId: CAT.extra }),
      row('2027-02-10', -500000, { categoryId: CAT.health }),
    ]
    const result = evaluate(steady(300000, 200000, 700000, { extraRows }), [
      plan({ cents: 300000 }),
    ])
    expect(result.summary.cashCents).toBe(700000)
    // O gasto marcado para fevereiro (5.000) entra no lugar dos 2.000 típicos.
    expect(result.plans[0]?.month).toBe('2027-05')
  })
})

describe('vários planos', () => {
  const life = steady(500000, 300000, 1000000)
  const bike = plan({ id: 'moto', title: 'Moto', kind: 'motorcycle', cents: 1500000 })
  const laptop = plan({ id: 'note', title: 'Notebook', priority: 2, cents: 600000 })

  it('o de trás não atrasa o da frente em mais de 1 mês', () => {
    const [first, second] = evaluate(life, [laptop, bike]).plans
    expect(first?.planId).toBe('moto')
    const alone = one(life, { ...laptop, priority: 1 })
    expect(second?.month === null || (second?.month ?? '') > (alone.month ?? '')).toBe(true)
    expect(second?.reasons).toContainEqual({ code: 'higher_priority', planIds: ['moto'] })
  })

  it('trocar a ordem troca quem espera', () => {
    const swapped = evaluate(life, [
      { ...bike, priority: 2 },
      { ...laptop, priority: 1 },
    ]).plans
    expect(swapped.map((p) => p.planId)).toEqual(['note', 'moto'])
    expect(swapped[0]?.month).toBe(one(life, laptop).month)
  })

  it('dois planos nunca gastam o mesmo dinheiro no mesmo mês', () => {
    // Cada um, sozinho, daria agora. Os dois juntos furam a reserva.
    const rich = steady(500000, 300000, 1500000)
    const a = plan({ id: 'a', cents: 550000 })
    const b = plan({ id: 'b', priority: 2, cents: 550000 })
    expect(one(rich, a).verdict).toBe('buy_now')
    expect(one(rich, b).verdict).toBe('buy_now')
    const [first, second] = evaluate(rich, [a, b]).plans
    expect(first?.verdict).toBe('buy_now')
    expect(second?.verdict).toBe('wait')
  })

  it('o separado para outro plano não conta, e usar aparece como dica', () => {
    const saved = { ...laptop, depositedCents: 400000 }
    const with2 = evaluate(life, [bike, saved]).plans[0]
    const tip = with2?.levers.find((l) => l.type === 'use_other_plan')
    expect(tip).toMatchObject({ planId: 'note', cents: 400000 })
    expect(tip?.monthsGained).toBeGreaterThanOrEqual(1)
  })

  it('sonho distante não segura a fila', () => {
    const house = plan({ id: 'casa', title: 'Casa', kind: 'property', cents: 90000000 })
    const behind = evaluate(life, [house, laptop]).plans[1]
    expect(behind?.month).toBe(one(life, { ...laptop, priority: 1 }).month)
  })
})

describe('o que adianta e quanto guardar', () => {
  const life = steady(300000, 220000, 100000)
  const base = one(life, plan({ cents: 240000 }))

  it('cada dica, aplicada de verdade, dá a data prometida', () => {
    const cut = base.levers.find((l) => l.type === 'cut_category')
    expect(cut).toBeDefined()
    const after = one(steady(300000, 220000 - (cut?.cents ?? 0), 100000), plan({ cents: 240000 }))
    expect(after.month).toBe(cut?.month)

    const lump = base.levers.find((l) => l.type === 'lump_sum')
    const paid = one(steady(300000, 220000, 100000 + (lump?.cents ?? 0)), plan({ cents: 240000 }))
    expect(paid.scenarios.likely.today).toBe(true)
  })

  it('guardar o sugerido completa o plano e a reserva até a data', () => {
    const c = base.contribution
    expect(c).toMatchObject({ setAsideNowCents: 0, suggestedCents: 22000, toReserveCents: 51000 })
    // 11 meses contando este. As duas partes cabem na sobra de 800.
    expect(22000 * 11).toBeGreaterThanOrEqual(240000)
    expect(22000 + 51000).toBeLessThanOrEqual(80000)
  })

  it('a parte da reserva conta o custo mensal novo e o que já foi separado', () => {
    // Reserva hoje: 3 × 3.500 = 10.500. Com o carro, sobe pelo custo de manter.
    const car = one(
      steady(600000, 350000, 1300000),
      plan({ title: 'Carro', kind: 'car', cents: 4000000, details: { condition: 'used' } }),
    )
    const c = car.contribution
    // Contando este mês.
    const wait = (car.scenarios.likely.monthsAway ?? 0) + 1
    const reserveGrowth = 3 * (car.cost?.monthlyCashCents ?? 0)
    expect(c?.setAsideNowCents).toBe(250000)
    expect((c?.toReserveCents ?? 0) * wait).toBeGreaterThanOrEqual(reserveGrowth)

    // Separar não cria dinheiro: some da parte do plano, não da parte da reserva.
    const before = one(life, plan({ cents: 240000 })).contribution
    const after = one(life, plan({ cents: 240000, depositedCents: 60000 })).contribution
    const total = (x: typeof before) => (x?.suggestedCents ?? 0) + (x?.toReserveCents ?? 0)
    expect(Math.abs(total(before) - total(after))).toBeLessThanOrEqual(1000)
  })

  it('com um valor escolhido, diz quando completa', () => {
    const p = one(life, plan({ cents: 240000, chosenMonthlyCents: 40000 }))
    expect(p.contribution?.chosenReaches).toBe('2027-05')
  })

  it('progresso: separado no app mais guardado fora', () => {
    const p = one(life, plan({ cents: 240000, depositedCents: 60000, savedElsewhereCents: 60000 }))
    expect(p.progress).toEqual({ savedCents: 120000, neededCents: 240000, percent: 50 })
  })
})

describe('formas de pagar', () => {
  it('financiado chega antes e custa mais; consórcio não promete data', () => {
    const p = one(
      steady(800000, 350000, 3000000),
      plan({ title: 'Carro', kind: 'car', cents: 6500000 }),
    )
    const by = Object.fromEntries(p.payments.map((o) => [o.mode, o]))
    expect((by.financing?.month ?? '') < (by.cash?.month ?? '')).toBe(true)
    expect(by.financing?.extraCents).toBeGreaterThan(0)
    expect(by.financing?.basis).toBe('assumption')
    expect(by.consortium).toMatchObject({ month: null, blockedBy: 'draw' })
    // A recomendação não muda por existir crédito.
    expect(p.verdict).toBe('wait')
  })

  it('a proposta da pessoa vale no lugar da média', () => {
    const p = one(
      steady(800000, 350000, 3000000),
      plan({
        kind: 'car',
        cents: 6500000,
        offers: [{ mode: 'financing', downPaymentCents: 2000000, monthlyRateBp: 150, months: 36 }],
      }),
    )
    expect(p.payments.map((o) => [o.mode, o.basis])).toEqual([
      ['cash', 'user'],
      ['financing', 'user'],
    ])
  })
})

describe('o que nunca pode acontecer', () => {
  const at = (m: string | null) => m ?? '9999-12'
  const incomes = [150000, 300000, 700000]
  const cashes = [0, 400000, 2500000]
  const prices = [30000, 250000, 1200000, 5000000]
  const kinds = ['electronics', 'car', 'trip'] as const

  it('apertado ≤ provável ≤ conservador; preço maior ou dinheiro menor nunca adianta', () => {
    for (const kind of kinds) {
      for (const income of incomes) {
        const life = (cash: Cents): Life => ({
          income: [0.9, 1.1, 1, 0.8, 1.2, 1].map((f) => Math.round(income * f)),
          spending: [0.7, 0.8, 0.6, 0.75, 0.7, 0.9].map((f) => Math.round(income * f)),
          cash,
        })
        let byCash = new Map<number, string>()
        for (const cash of cashes) {
          let last = ''
          const row = new Map<number, string>()
          for (const cents of prices) {
            const { scenarios: s, verdict } = one(life(cash), plan({ kind, cents }))
            const label = `${kind} renda ${String(income)} caixa ${String(cash)} preço ${String(cents)}`
            expect(at(s.tight.month) <= at(s.likely.month), label).toBe(true)
            expect(at(s.likely.month) <= at(s.conservative.month), label).toBe(true)
            expect(at(s.likely.month) >= last, `${label}: mais caro adiantou`).toBe(true)
            expect(
              at(s.likely.month) <= (byCash.get(cents) ?? '9999-12'),
              `${label}: mais dinheiro atrasou`,
            ).toBe(true)
            if (verdict === 'buy_now') expect(s.conservative.today, label).toBe(true)
            last = at(s.likely.month)
            row.set(cents, last)
          }
          byCash = row
        }
      }
    }
  })

  it('por até o valor confortável, a resposta é sempre "dá agora"', () => {
    for (const cash of cashes) {
      for (const kind of kinds) {
        const life = steady(700000, 350000, cash)
        const free = one(life, plan({ kind })).comfortable?.nowCents ?? 0
        if (free === 0) continue
        expect(one(life, plan({ kind, cents: free })).scenarios.likely.today).toBe(true)
      }
    }
  })

  it('recusa valor negativo e preço zero', () => {
    const life = steady(300000, 200000, 0)
    expect(() => one(life, plan({ cents: 0 }))).toThrow(RangeError)
    expect(() => one(life, plan({ cents: 100, depositedCents: -1 }))).toThrow(RangeError)
    expect(() => one(life, plan({ cents: 1.5 }))).toThrow(TypeError)
  })

  it('dez planos em um histórico longo respondem rápido', () => {
    const extraRows = Array.from({ length: 6000 }, (_, i) =>
      row(
        `2026-${String((i % 6) + 6).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
        -100,
      ),
    )
    const plans = Array.from({ length: 10 }, (_, i) =>
      plan({
        id: `p${String(i)}`,
        priority: i + 1,
        cents: 300000 + i * 50000,
        depositedCents: 1000,
      }),
    )
    const life = steady(900000, 400000, 1000000, { extraRows })
    const insights = lifeOf(life)
    const started = Date.now()
    evaluatePlans({ insights, plans, settings: SETTINGS })
    // Teto folgado para a máquina do CI; aqui leva bem menos.
    expect(Date.now() - started).toBeLessThan(3000)
  })
})
