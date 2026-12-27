import { describe, expect, it } from 'vitest'

import { renderAlert, type RenderContext } from './catalog.ts'
import type { AlertPayload } from './payload.ts'
import { runMonitors } from './runMonitors.ts'
import { alertMonths, alertStanding, type StandingInput } from './standing.ts'
import { ACCOUNT, CATEGORIES, id, input, rule, tx } from './testing.ts'

const ctx: RenderContext = {
  money: (cents) => `R$ ${String(cents / 100)}`,
  categoryName: () => 'Mercado',
}
const base: StandingInput = {
  today: '2026-12-20',
  categories: CATEGORIES,
  transactions: [],
  budgets: [{ categoryId: id('mercado'), month: '2026-11', plannedCents: 60_000 }],
  reimbursements: [],
  cited: new Map(),
  openWishes: new Set(),
}
const check = (payload: AlertPayload, over: Partial<StandingInput> = {}) =>
  alertStanding({ ...base, ...over })(payload, ctx)

const budget: AlertPayload = {
  type: 'budget_threshold',
  categoryId: id('mercado'),
  month: '2026-12',
  level: 80,
  plannedCents: 80_000,
  spentCents: 66_000,
}

describe('o aviso de teto ao ser mostrado', () => {
  it('traz o gasto e o teto de agora, os mesmos do Orçamento', () => {
    const now = check(budget, { transactions: [tx('2026-12-03', -50_000, 'mercado')] })
    expect(now).toEqual({
      stands: true,
      payload: { ...budget, plannedCents: 60_000, spentCents: 50_000 },
    })
  })

  it('passou do teto depois do aviso de 80%: vira o de 100%', () => {
    const now = check(budget, { transactions: [tx('2026-12-03', -61_000, 'mercado')] })
    expect(now).toMatchObject({ stands: true, payload: { level: 100 } })
  })

  it('o gasto caiu: diz que não vale mais, com os dois números', () => {
    const now = check(budget, { transactions: [tx('2026-12-03', -33_059, 'mercado')] })
    expect(now).toEqual({
      stands: false,
      title: 'Mercado está com folga no teto',
      body: 'Agora são R$ 330.59 de R$ 600. Quando o aviso saiu, eram R$ 660 de R$ 800.',
    })
  })

  it('sem teto e mês que já fechou também não valem', () => {
    expect(check(budget, { budgets: [] })).toMatchObject({
      stands: false,
      title: 'Mercado não tem mais teto',
    })
    expect(
      check(budget, { today: '2027-01-02', transactions: [tx('2026-12-03', -54_000, 'mercado')] }),
    ).toMatchObject({ stands: false, title: 'Mercado fechou dezembro em 90% do teto' })
  })

  it('o aviso que acabou de sair vale, sem mudar nada', () => {
    const transactions = [tx('2026-12-03', -50_000, 'mercado'), tx('2026-12-19', -2_000, 'mercado')]
    const [draft] = runMonitors(
      input({
        now: { date: base.today, time: '10:00' },
        transactions,
        budgets: base.budgets,
        rules: [rule('budget_threshold')],
      }),
    )
    if (draft === undefined) throw new Error('faltou o aviso')
    expect(check(draft.payload, { transactions })).toEqual({ stands: true, payload: draft.payload })
  })
})

describe('os outros avisos', () => {
  const focus: AlertPayload = {
    type: 'month_focus',
    month: '2026-12',
    categoryId: id('mercado'),
    count: 2,
    maxCount: 2,
    spentCents: 5_000,
    stage: 'at',
    daysLeft: 20,
  }
  const twice = [tx('2026-12-02', -2_000, 'mercado'), tx('2026-12-09', -3_000, 'mercado')]

  it('foco: conta de novo as vezes e os dias que faltam', () => {
    expect(check(focus, { transactions: twice })).toEqual({
      stands: true,
      payload: { ...focus, daysLeft: 11 },
    })
    expect(
      check(focus, { transactions: [...twice, tx('2026-12-10', -1_000, 'mercado')] }),
    ).toMatchObject({ stands: true, payload: { count: 3, stage: 'over', spentCents: 6_000 } })
    expect(check(focus, { transactions: twice.slice(1) })).toMatchObject({
      stands: false,
      body: 'Agora: 1 vez, e o combinado era até 2.',
    })
  })

  it('cobrança repetida, gasto fora do normal e tarifa: o lançamento sumiu ou mudou', () => {
    const [a, b] = [
      tx('2026-12-08', -5_590, 'lazer', { id: id('a') }),
      tx('2026-12-09', -5_590, 'lazer', { id: id('b') }),
    ]
    const double: AlertPayload = {
      type: 'duplicate_charge',
      accountId: ACCOUNT,
      amountCents: 5_590,
      transactions: [
        { id: a.id, occurredOn: a.occurredOn },
        { id: b.id, occurredOn: b.occurredOn },
      ],
    }
    const both = new Map([a, b].map((t) => [t.id, t]))
    expect(check(double, { cited: both })).toEqual({ stands: true, payload: double })
    expect(check(double, { cited: new Map([[a.id, a]]) })).toMatchObject({
      stands: false,
      title: 'Este aviso pode não valer mais',
    })
    const fee: AlertPayload = {
      type: 'fee_spotted',
      transactionId: a.id,
      kind: 'fee',
      amountCents: 1_290,
      occurredOn: a.occurredOn,
    }
    expect(check(fee, { cited: both })).toMatchObject({
      stands: false,
      title: 'Este aviso não vale mais',
    })
    const unusual: AlertPayload = {
      type: 'unusual_spend',
      transactionId: a.id,
      categoryId: id('mercado'),
      occurredOn: a.occurredOn,
      amountCents: 5_590,
      typicalCents: 1_000,
    }
    // Era de Mercado; a pessoa corrigiu para Lazer.
    expect(check(unusual, { cited: both })).toMatchObject({ stands: false })
    // Continua em Lazer, e R$ 20 alguém vai devolver: vale, com o que é dela.
    const mine: AlertPayload = { ...unusual, categoryId: id('lazer') }
    expect(
      check(mine, {
        cited: both,
        reimbursements: [
          { expenseTransactionId: a.id, amountCents: 2_000, settledTransactionId: null },
        ],
      }),
    ).toMatchObject({ stands: true, payload: { amountCents: 3_590 } })
  })

  it('compra adiada: só vale enquanto espera a resposta', () => {
    const wish: AlertPayload = {
      type: 'wish_check',
      wishId: id('fone'),
      amountCents: 30_000,
      remindOn: '2026-12-15',
    }
    expect(check(wish, { openWishes: new Set([id('fone')]) })).toMatchObject({ stands: true })
    expect(check(wish)).toMatchObject({ stands: false, title: 'Compra já decidida' })
  })

  it('só pede os meses de teto e de foco', () => {
    expect(alertMonths([budget, { ...focus, month: '2026-11' }, budget])).toEqual([
      '2026-11',
      '2026-12',
    ])
    expect(alertMonths([])).toEqual([])
  })

  it('o texto do aviso continua saindo do catálogo', () => {
    const now = check(budget, { transactions: [tx('2026-12-03', -50_000, 'mercado')] })
    if (!now.stands) throw new Error('devia valer')
    expect(renderAlert(now.payload, ctx).title).toBe('Mercado chegou a 83% do teto')
  })
})
