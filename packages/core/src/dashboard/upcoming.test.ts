import { describe, expect, it } from 'vitest'

import type { StatementSummary } from '../card/statement.ts'
import type { Series } from '../recurring/series.ts'
import { upcoming } from './upcoming.ts'

const TODAY = '2026-12-24'
const base = {
  today: TODAY,
  until: '2027-01-15',
  cardAccountIds: new Set(['cartao']),
  scheduled: [],
  statements: [],
  series: [],
}

const statement = (over: Partial<StatementSummary>): StatementSummary => ({
  month: '2027-01',
  opensOn: '2026-11-28',
  closesOn: '2026-12-28',
  dueOn: '2027-01-05',
  totalCents: 90000,
  paidCents: 0,
  remainingCents: 90000,
  status: 'open',
  ...over,
})

const series = (over: Partial<Series> & { accountId?: string } = {}): Series => {
  const last = {
    id: 'x',
    accountId: over.accountId ?? 'banco',
    occurredOn: '2026-12-10',
    amountCents: 85000,
  }
  return {
    seriesKey: 'aluguel',
    cadence: 'monthly',
    charges: [last],
    last,
    typicalCents: 85000,
    nextOn: '2027-01-10',
    priceChange: null,
    isNew: false,
    fromKeyword: false,
    toPerson: false,
    variable: false,
    ...over,
  }
}

const row = (id: string, occurredOn: string, amountCents: number, description = 'Aluguel') => ({
  id,
  accountId: 'banco',
  occurredOn,
  amountCents,
  description,
})

describe('upcoming', () => {
  it('junta as três fontes em ordem de data e soma o que sai e o que entra', () => {
    const result = upcoming({
      ...base,
      scheduled: [row('s', '2027-01-05', 320000, 'Salário'), row('hoje', TODAY, -100)],
      statements: [{ cardId: 'cartao', name: 'Cartão', statement: statement({}) }],
      series: [{ series: series(), label: 'Aluguel' }],
    })
    expect(result.items.map((i) => [i.on, i.label, i.amountCents, i.estimated])).toEqual([
      ['2027-01-05', 'Salário', 320000, false],
      ['2027-01-05', 'Cartão', -90000, true],
      ['2027-01-10', 'Aluguel', -85000, true],
    ])
    expect(result).toMatchObject({ outCents: 175000, inCents: 320000 })
  })

  it('conta que volta e já está lançada para frente aparece uma vez só', () => {
    const result = upcoming({
      ...base,
      scheduled: [row('a', '2027-01-08', -86000)],
      series: [{ series: series(), label: 'Aluguel' }],
    })
    expect(result.items.map((i) => i.key)).toEqual(['a'])
  })

  it('conta no cartão chega pela fatura, e parcela futura do cartão não conta', () => {
    const result = upcoming({
      ...base,
      scheduled: [{ ...row('p', '2027-01-03', -5000), accountId: 'cartao' }],
      series: [{ series: series({ accountId: 'cartao' }), label: 'Streaming' }],
    })
    expect(result).toEqual({ items: [], outCents: 0, inCents: 0 })
  })

  it('fatura vencida aparece hoje; paga e futura ficam de fora', () => {
    const result = upcoming({
      ...base,
      statements: [
        {
          cardId: 'c',
          name: 'Vencida',
          statement: statement({ dueOn: '2026-12-05', status: 'overdue' }),
        },
        {
          cardId: 'c',
          name: 'Paga',
          statement: statement({ remainingCents: 0, status: 'paid' }),
        },
        { cardId: 'c', name: 'Futura', statement: statement({ status: 'future' }) },
      ],
    })
    expect(result.items.map((i) => [i.label, i.on, i.estimated])).toEqual([
      ['Vencida', TODAY, false],
    ])
  })

  it('depois do limite não entra', () => {
    expect(
      upcoming({ ...base, until: '2027-01-09', series: [{ series: series(), label: 'x' }] }).items,
    ).toEqual([])
  })

  it('dívida que veio no saldo inicial do cartão também sai da conta', () => {
    const debts = [{ cardId: 'cartao', name: 'Norte', debt: { cents: 80000, dueOn: '2027-01-05' } }]
    expect(upcoming({ ...base, debts }).items).toEqual([
      {
        key: 'cartao:antes',
        source: 'statement',
        on: '2027-01-05',
        label: 'Norte',
        amountCents: -80000,
        estimated: true,
      },
    ])
    const paid = [{ cardId: 'cartao', name: 'Norte', debt: { cents: 0, dueOn: '2027-01-05' } }]
    expect(upcoming({ ...base, debts: paid }).items).toEqual([])
  })

  it('conta de valor variável usa a mediana, não a última', () => {
    const light = series({ variable: true, typicalCents: 15000 })
    const [item] = upcoming({ ...base, series: [{ series: light, label: 'Luz' }] }).items
    expect(item?.amountCents).toBe(-15000)
  })
})
