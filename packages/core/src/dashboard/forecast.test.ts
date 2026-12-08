import { describe, expect, it } from 'vitest'

import type { CardEntry } from '../card/statement.ts'
import type { Flow } from './flows.ts'
import { cardDueUntilMonthEnd, monthForecast } from './forecast.ts'

const flow = (kind: Flow['kind'], accountId: string, cents: number): Flow => ({
  occurredOn: '2026-12-05',
  accountId,
  categoryId: null,
  kind,
  cents,
})

const CARDS = new Set(['cartao'])

describe('monthForecast', () => {
  it('saldo − fatura − gasto que falta + receita que falta', () => {
    const result = monthForecast({
      cashBalanceCents: 300000,
      cardDueCents: 120000,
      flows: [flow('expense', 'banco', 50000), flow('income', 'banco', 100000)],
      history: [
        {
          month: '2026-10',
          flows: [flow('expense', 'banco', 150000), flow('income', 'banco', 500000)],
        },
        {
          month: '2026-11',
          flows: [flow('expense', 'banco', 250000), flow('income', 'banco', 500000)],
        },
      ],
      cardAccountIds: CARDS,
    })
    expect(result).toEqual({
      forecastCents: 300000 - 120000 - 150000 + 400000,
      cashBalanceCents: 300000,
      cardDueCents: 120000,
      expectedSpendingCents: 150000,
      expectedIncomeCents: 400000,
      historyMonths: 2,
    })
  })

  it('gasto e estorno no cartão ficam de fora (chegam pela fatura)', () => {
    const result = monthForecast({
      cashBalanceCents: 0,
      cardDueCents: 0,
      flows: [],
      history: [
        {
          month: '2026-11',
          flows: [flow('expense', 'cartao', 90000), flow('income', 'cartao', 5000)],
        },
      ],
      cardAccountIds: CARDS,
    })
    expect(result.expectedSpendingCents).toBe(0)
    expect(result.expectedIncomeCents).toBe(0)
  })

  it('mês que já passou da média não prevê gasto nem receita negativos', () => {
    const result = monthForecast({
      cashBalanceCents: 1000,
      cardDueCents: 0,
      flows: [flow('expense', 'banco', 90000), flow('income', 'banco', 900000)],
      history: [{ month: '2026-11', flows: [flow('expense', 'banco', 10000)] }],
      cardAccountIds: CARDS,
    })
    expect(result).toMatchObject({
      expectedSpendingCents: 0,
      expectedIncomeCents: 0,
      forecastCents: 1000,
    })
  })

  it('sem histórico fica só o saldo menos as faturas', () => {
    const result = monthForecast({
      cashBalanceCents: 1000,
      cardDueCents: 400,
      flows: [flow('expense', 'banco', 300)],
      history: [],
      cardAccountIds: CARDS,
    })
    expect(result).toMatchObject({ forecastCents: 600, historyMonths: 0 })
  })
})

describe('cardDueUntilMonthEnd', () => {
  const buy = (occurredOn: string, amountCents: number): CardEntry => ({
    occurredOn,
    amountCents,
    transferId: null,
  })
  const card = (entries: CardEntry[], today = '2026-12-08') => ({
    entries,
    cycle: { closingDay: 3, dueDay: 10 },
    openingBalanceCents: 0,
    today,
  })

  it('soma o que falta das faturas que vencem até o fim do mês, as vencidas incluídas', () => {
    const due = cardDueUntilMonthEnd('2026-12', [
      card([
        buy('2026-10-20', -1000), // fatura de novembro, vencida
        buy('2026-11-20', -5000), // dezembro, vence dia 10
        buy('2026-12-05', -7000), // janeiro, vence em 2027
      ]),
    ])
    expect(due).toBe(6000)
  })

  it('soma vários cartões e ignora fatura que ainda nem abriu', () => {
    const due = cardDueUntilMonthEnd('2026-12', [
      card([buy('2026-11-20', -5000)]),
      card([buy('2026-11-25', -2500), buy('2027-03-01', -9999)]),
    ])
    expect(due).toBe(7500)
  })
})
