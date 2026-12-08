import { describe, expect, it } from 'vitest'

import {
  cardLimit,
  cardStatements,
  currentStatement,
  isCardPayment,
  statementFor,
  type CardEntry,
} from './statement.ts'

const CYCLE = { closingDay: 3, dueDay: 10 }

const buy = (occurredOn: string, amountCents: number): CardEntry => ({
  occurredOn,
  amountCents,
  transferId: null,
})
const pay = (occurredOn: string, amountCents: number): CardEntry => ({
  occurredOn,
  amountCents,
  transferId: 'pagamento',
})

const base = { cycle: CYCLE, openingBalanceCents: 0 }

describe('cardStatements', () => {
  it('soma as compras de cada fatura e quita da mais antiga para a mais nova', () => {
    const entries = [
      buy('2026-11-20', -10000), // fatura de dezembro
      buy('2026-12-01', -5000), // dezembro
      buy('2026-12-05', -7000), // janeiro
      pay('2026-12-08', 12000),
    ]
    const statements = cardStatements({ ...base, entries, today: '2026-12-09' })
    expect(statements).toMatchObject([
      { month: '2026-12', totalCents: 15000, paidCents: 12000, remainingCents: 3000 },
      { month: '2027-01', totalCents: 7000, paidCents: 0, remainingCents: 7000 },
    ])
    expect(statements[0]?.status).toBe('closed')
    expect(statements[1]?.status).toBe('open')
  })

  it('situação: paga, vencida e futura', () => {
    const entries = [buy('2026-11-20', -10000), buy('2027-02-20', -3000)]
    const unpaid = cardStatements({ ...base, entries, today: '2026-12-11' })
    expect(unpaid[0]?.status).toBe('overdue')
    expect(unpaid[1]?.status).toBe('future')

    const paid = cardStatements({
      ...base,
      entries: [...entries, pay('2026-12-09', 10000)],
      today: '2026-12-11',
    })
    expect(paid[0]?.status).toBe('paid')
  })

  it('no dia do vencimento ainda não está vencida', () => {
    const [statement] = cardStatements({
      ...base,
      entries: [buy('2026-11-20', -10000)],
      today: '2026-12-10',
    })
    expect(statement?.status).toBe('closed')
  })

  it('estorno diminui a fatura; estorno maior que as compras vira crédito para a seguinte', () => {
    const entries = [
      buy('2026-11-20', -10000),
      buy('2026-11-21', 2500), // estorno parcial
      buy('2026-12-10', 4000), // estorno sem compra na fatura de janeiro
      buy('2027-01-10', -6000), // fevereiro
    ]
    const statements = cardStatements({ ...base, entries, today: '2027-01-20' })
    expect(statements).toMatchObject([
      { month: '2026-12', totalCents: 7500, remainingCents: 7500 },
      { month: '2027-01', totalCents: -4000, remainingCents: 0, status: 'paid' },
      { month: '2027-02', totalCents: 6000, paidCents: 4000, remainingCents: 2000 },
    ])
  })

  it('saldo inicial negativo é dívida anterior e come o pagamento primeiro', () => {
    const [statement] = cardStatements({
      cycle: CYCLE,
      openingBalanceCents: -5000,
      entries: [buy('2026-11-20', -10000), pay('2026-12-08', 10000)],
      today: '2026-12-09',
    })
    expect(statement).toMatchObject({ paidCents: 5000, remainingCents: 5000 })
  })

  it('transferência que sai do cartão conta como compra (não é pagamento)', () => {
    expect(isCardPayment(pay('2026-12-01', 100))).toBe(true)
    expect(isCardPayment(pay('2026-12-01', -100))).toBe(false)
    expect(isCardPayment(buy('2026-12-01', 100))).toBe(false)
    const [statement] = cardStatements({
      ...base,
      entries: [pay('2026-11-20', -3000)],
      today: '2026-12-01',
    })
    expect(statement?.totalCents).toBe(3000)
  })
})

describe('statementFor e currentStatement', () => {
  it('mês sem lançamento vem zerado', () => {
    expect(statementFor('2027-05', { ...base, entries: [], today: '2026-12-01' })).toEqual({
      month: '2027-05',
      opensOn: '2027-04-03',
      closesOn: '2027-05-03',
      dueOn: '2027-05-10',
      totalCents: 0,
      paidCents: 0,
      remainingCents: 0,
      status: 'future',
    })
  })

  it('a atual é a fechada que falta pagar; sem ela, a aberta', () => {
    const entries = [buy('2026-11-20', -10000), buy('2026-12-05', -7000)]
    expect(currentStatement({ ...base, entries, today: '2026-12-09' }).month).toBe('2026-12')
    const paid = [...entries, pay('2026-12-08', 10000)]
    expect(currentStatement({ ...base, entries: paid, today: '2026-12-09' }).month).toBe('2027-01')
    expect(currentStatement({ ...base, entries: [], today: '2026-12-09' })).toMatchObject({
      month: '2027-01',
      totalCents: 0,
      status: 'open',
    })
  })
})

describe('cardLimit', () => {
  it('usa o saldo devido, parcelas futuras incluídas', () => {
    expect(cardLimit(500000, -120000)).toEqual({ usedCents: 120000, availableCents: 380000 })
  })
  it('saldo positivo não usa limite', () => {
    expect(cardLimit(500000, 3000)).toEqual({ usedCents: 0, availableCents: 500000 })
  })
  it('limite estourado fica negativo', () => {
    expect(cardLimit(100000, -150000)).toEqual({ usedCents: 150000, availableCents: -50000 })
  })
})
