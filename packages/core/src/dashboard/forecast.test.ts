import { describe, expect, it } from 'vitest'

import type { CardEntry } from '../card/statement.ts'
import type { Flow } from './flows.ts'
import { cardDueUntilMonthEnd, monthForecast } from './forecast.ts'

const NOW = { month: '2026-12', today: '2026-12-08' }

const flow = (
  kind: Flow['kind'],
  accountId: string,
  cents: number,
  occurredOn = '2026-12-05',
): Flow => ({
  occurredOn,
  accountId,
  categoryId: null,
  kind,
  cents,
})

const CARDS = new Set(['cartao'])

describe('monthForecast', () => {
  it('saldo − fatura − contas em aberto − ritmo do resto do mês + receita que falta', () => {
    const result = monthForecast({
      ...NOW,
      cashBalanceCents: 300000,
      cardDueCents: 120000,
      flows: [flow('expense', 'banco', 50000), flow('income', 'banco', 100000)],
      history: [
        {
          month: '2026-10',
          flows: [
            flow('expense', 'banco', 90000, '2026-10-05'),
            flow('expense', 'banco', 60000, '2026-10-20'),
            flow('income', 'banco', 500000, '2026-10-05'),
          ],
        },
        {
          month: '2026-11',
          flows: [
            flow('expense', 'banco', 150000, '2026-11-08'),
            flow('expense', 'banco', 100000, '2026-11-09'),
            flow('income', 'banco', 500000, '2026-11-05'),
          ],
        },
      ],
      open: [
        { label: 'Luz', on: '2026-12-20', cents: 7000, accountId: null },
        // Cai no cartão: chega ao saldo pela fatura.
        { label: 'Streaming', on: '2026-12-21', cents: 3000, accountId: 'cartao' },
      ],
      cardAccountIds: CARDS,
    })
    expect(result).toEqual({
      forecastCents: 300000 - 120000 - (80000 + 7000) + 400000,
      cashBalanceCents: 300000,
      cardDueCents: 120000,
      scheduledCents: 0,
      expectedSpendingCents: 87000,
      expectedIncomeCents: 400000,
      historyMonths: 2,
    })
  })

  it('gasto e estorno no cartão ficam de fora (chegam pela fatura)', () => {
    const result = monthForecast({
      ...NOW,
      cashBalanceCents: 0,
      cardDueCents: 0,
      flows: [],
      history: [
        {
          month: '2026-11',
          flows: [
            flow('expense', 'cartao', 90000, '2026-11-20'),
            flow('income', 'cartao', 5000, '2026-11-20'),
          ],
        },
      ],
      cardAccountIds: CARDS,
    })
    expect(result.expectedSpendingCents).toBe(0)
    expect(result.expectedIncomeCents).toBe(0)
  })

  it('mês que já passou da média não prevê receita negativa, e o ritmo continua', () => {
    const result = monthForecast({
      ...NOW,
      cashBalanceCents: 1000,
      cardDueCents: 0,
      flows: [flow('expense', 'banco', 90000), flow('income', 'banco', 900000)],
      history: [{ month: '2026-11', flows: [flow('expense', 'banco', 10000, '2026-11-20')] }],
      cardAccountIds: CARDS,
    })
    expect(result).toMatchObject({
      expectedSpendingCents: 10000,
      expectedIncomeCents: 0,
      forecastCents: 1000 - 10000,
    })
  })

  it('o que já está lançado para depois de hoje entra uma vez só', () => {
    const result = monthForecast({
      ...NOW,
      cashBalanceCents: 100000,
      cardDueCents: 0,
      scheduledCents: -30000,
      flows: [flow('expense', 'banco', 30000, '2026-12-20')],
      history: [{ month: '2026-11', flows: [flow('expense', 'banco', 20000, '2026-11-20')] }],
      cardAccountIds: CARDS,
    })
    expect(result).toMatchObject({
      scheduledCents: -30000,
      expectedSpendingCents: 20000,
      forecastCents: 100000 - 30000 - 20000,
    })
  })

  it('sem histórico fica só o saldo menos as faturas', () => {
    const result = monthForecast({
      ...NOW,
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

  it('conta a dívida de antes do app, menos o que já foi pago', () => {
    const old = { ...card([]), openingBalanceCents: -8000 }
    expect(cardDueUntilMonthEnd('2026-12', [old])).toBe(8000)
    const payment = { occurredOn: '2026-12-02', amountCents: 3000, transferId: 'p' }
    expect(cardDueUntilMonthEnd('2026-12', [{ ...old, entries: [payment] }])).toBe(5000)
  })

  it('a dívida anterior só pesa neste mês se vencer nele', () => {
    const old = { ...card([], '2026-12-20'), openingBalanceCents: -8000 }
    expect(cardDueUntilMonthEnd('2026-12', [old])).toBe(0)
    expect(cardDueUntilMonthEnd('2027-01', [old])).toBe(8000)
  })
})
