import { describe, expect, it } from 'vitest'

import {
  billDates,
  billDues,
  guessBillSeries,
  openBills,
  type Bill,
  type BillCharge,
} from './bills.ts'

const KEY = 'a'.repeat(64)
const bill = (over: Partial<Bill> = {}): Bill => ({
  id: 'luz',
  name: 'Luz',
  amountCents: 15_000,
  varies: false,
  cadence: 'monthly',
  firstDueOn: '2026-10-31',
  endsOn: null,
  categoryId: null,
  accountId: null,
  seriesKey: null,
  ...over,
})
const charge = (id: string, occurredOn: string, amountCents: number): BillCharge => ({
  id,
  occurredOn,
  amountCents,
  seriesKey: KEY,
})
const dues = (over: Partial<Parameters<typeof billDues>[0]> = {}) =>
  billDues({
    bills: [bill()],
    payments: [],
    charges: [],
    today: '2026-12-10',
    from: '2026-11-01',
    to: '2027-01-31',
    ...over,
  })

describe('billDates', () => {
  it('dia 31 cai no último dia do mês curto e volta ao 31', () => {
    expect(billDates(bill(), '2026-10-01', '2027-03-31')).toEqual([
      '2026-10-31',
      '2026-11-30',
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ])
  })

  it('uma vez só, por ano, e com fim', () => {
    expect(billDates(bill({ cadence: 'once' }), '2026-01-01', '2028-01-01')).toEqual(['2026-10-31'])
    expect(billDates(bill({ cadence: 'yearly' }), '2027-01-01', '2028-12-31')).toEqual([
      '2027-10-31',
      '2028-10-31',
    ])
    expect(billDates(bill({ endsOn: '2026-12-01' }), '2026-01-01', '2028-01-01')).toHaveLength(2)
  })
})

describe('billDues', () => {
  it('passou do dia sem pagar fica atrasada; a que vem, em aberto', () => {
    expect(dues().map((d) => [d.dueOn, d.state])).toEqual([
      ['2026-11-30', 'late'],
      ['2026-12-31', 'due'],
      ['2027-01-31', 'due'],
    ])
  })

  it('"paguei" e "neste mês não tem" valem mais que a conta do app', () => {
    const result = dues({
      payments: [
        { billId: 'luz', dueOn: '2026-11-30', status: 'paid', transactionId: 't1' },
        { billId: 'luz', dueOn: '2026-12-31', status: 'skipped', transactionId: null },
      ],
      charges: [charge('t1', '2026-11-28', 14_200)],
    })
    expect(result[0]).toMatchObject({ state: 'paid', amountCents: 14_200, marked: true })
    expect(result[1]).toMatchObject({ state: 'skipped', marked: true })
  })

  it('a cobrança do extrato paga o vencimento mais perto, uma vez só', () => {
    const result = dues({
      bills: [bill({ seriesKey: KEY })],
      charges: [charge('t1', '2026-12-04', 15_000)],
    })
    expect(result.map((d) => d.state)).toEqual(['paid', 'due', 'due'])
    expect(result[0]).toMatchObject({ marked: false, charge: { id: 't1' } })
  })

  it('cobrança já usada num "paguei" não paga outro mês', () => {
    const result = dues({
      bills: [
        bill({ seriesKey: KEY, firstDueOn: '2026-11-20' }),
        bill({ id: 'b', seriesKey: KEY }),
      ],
      payments: [{ billId: 'luz', dueOn: '2026-11-20', status: 'paid', transactionId: 't1' }],
      charges: [charge('t1', '2026-11-25', 15_000)],
      to: '2026-11-30',
    })
    expect(result.map((d) => [d.bill.id, d.state])).toEqual([
      ['luz', 'paid'],
      ['b', 'late'],
    ])
  })

  it('a que varia usa a mediana dos últimos três pagamentos', () => {
    const result = dues({
      bills: [bill({ seriesKey: KEY, varies: true })],
      charges: [
        charge('a', '2026-08-30', 90_000),
        charge('b', '2026-09-30', 10_000),
        charge('c', '2026-10-30', 20_000),
        charge('d', '2026-11-30', 14_000),
      ],
      from: '2026-12-01',
    })
    expect(result[0]).toMatchObject({ amountCents: 14_000, estimated: true })
  })
})

describe('quem paga o quê', () => {
  it('o valor exato ganha do dia mais perto, e cada cobrança paga uma só', () => {
    const a = bill({
      id: 'a',
      name: 'A',
      amountCents: 10_000,
      seriesKey: 'loja',
      firstDueOn: '2026-12-10',
    })
    const b = bill({
      id: 'b',
      name: 'B',
      amountCents: 11_000,
      seriesKey: 'loja',
      firstDueOn: '2026-12-10',
    })
    const charges = [
      { ...charge('x', '2026-12-10', 11_000), seriesKey: 'loja' },
      { ...charge('y', '2026-12-12', 10_000), seriesKey: 'loja' },
    ]
    const all = dues({ bills: [a, b], charges, from: '2026-12-01', to: '2026-12-31' })
    expect(all.map((d) => [d.bill.id, d.charge?.id])).toEqual([
      ['a', 'y'],
      ['b', 'x'],
    ])
  })

  it('compra de outro valor na mesma loja não paga a conta ligada', () => {
    const a = bill({ id: 'a', amountCents: 2_000, seriesKey: 'loja', firstDueOn: '2026-12-10' })
    const big = { ...charge('x', '2026-12-10', 30_000), seriesKey: 'loja' }
    expect(
      dues({ bills: [a], charges: [big], from: '2026-12-01', to: '2026-12-31' })[0]?.state,
    ).toBe('due')
  })

  it('"voltar para em aberto" vale mais que a cobrança reconhecida', () => {
    const a = bill({ id: 'a', amountCents: 2_000, seriesKey: 'loja', firstDueOn: '2026-12-10' })
    const own = { ...charge('x', '2026-12-10', 2_000), seriesKey: 'loja' }
    const [due] = dues({
      bills: [a],
      charges: [own],
      payments: [{ billId: 'a', dueOn: '2026-12-10', status: 'open', transactionId: null }],
      from: '2026-12-01',
      to: '2026-12-31',
    })
    expect(due).toMatchObject({ state: 'due', charge: null, marked: false, amountCents: 2_000 })
  })
})

describe('openBills', () => {
  it('atraso antigo não assombra a lista', () => {
    const all = dues({ from: '2026-10-01' })
    expect(openBills(all, '2026-12-10').map((d) => d.dueOn)).toEqual([
      '2026-11-30',
      '2026-12-31',
      '2027-01-31',
    ])
  })
})

describe('cobrança sem ligação', () => {
  const rent = bill({ id: 'a', name: 'Aluguel', firstDueOn: '2026-12-10', accountId: 'conta' })
  const named = (id: string, on: string, cents: number, nameKey: string, accountId = 'conta') => ({
    ...charge(id, on, cents),
    seriesKey: null,
    nameKey,
    accountId,
  })
  const state = (charges: BillCharge[], b = rent) =>
    dues({ bills: [b], charges, from: '2026-12-01', to: '2026-12-31' })[0]?.state

  it('mesmo nome e mesmo valor perto do dia: paga', () => {
    expect(state([named('x', '2026-12-08', 15_000, 'aluguel')])).toBe('paid')
    expect(state([named('x', '2026-12-08', 14_000, 'aluguel')])).toBe('due')
    expect(state([named('x', '2026-12-25', 15_000, 'aluguel')])).toBe('due')
    expect(state([named('x', '2026-12-08', 14_000, 'aluguel')], { ...rent, varies: true })).toBe(
      'paid',
    )
  })

  it('outro nome, mesmo valor e mesmo dia: nunca paga, e o app pergunta', () => {
    const past = [
      named('1', '2026-10-10', 15_000, 'imobiliaria sol'),
      named('2', '2026-11-11', 15_000, 'imobiliaria sol'),
    ]
    const now = named('3', '2026-12-10', 15_000, 'imobiliaria sol')
    const asks = (charges: BillCharge[], b = rent) => guessBillSeries([b], charges).get('a')?.id
    expect(state([...past, now])).toBe('due')
    expect(asks([...past, now])).toBe('3')
    // Antes do primeiro vencimento, só pergunta do que já se repetiu.
    expect(asks(past)).toBe('2')
    expect(asks(past.slice(0, 1))).toBeUndefined()
    expect(asks([now])).toBe('3')
    expect(asks([...past, now].map((c) => ({ ...c, accountId: 'outra' })))).toBeUndefined()
    // Já veio com o nome da conta, ou a pessoa já disse que são duas: não pergunta.
    expect(asks([...past, named('4', '2026-12-11', 15_000, 'aluguel')])).toBeUndefined()
    const hashed = past.map((c) => ({ ...c, seriesKey: 'h' }))
    expect(asks(hashed, { ...rent, otherSeries: ['h'] })).toBeUndefined()
  })

  it('toda semana, ou duas no mês, não é a conta do mês', () => {
    const weekly = ['2026-11-03', '2026-11-10', '2026-11-17', '2026-12-10'].map((on, i) =>
      named(String(i), on, 15_000, 'pix maria'),
    )
    expect(guessBillSeries([rent], weekly).size).toBe(0)
  })

  it('duas contas de mesmo valor: a mesma cobrança só é perguntada para uma', () => {
    const other = { ...rent, id: 'b', name: 'Condomínio' }
    const now = named('3', '2026-12-10', 15_000, 'imobiliaria sol')
    expect([...guessBillSeries([rent, other], [now]).keys()]).toEqual(['a'])
  })

  it('dois nomes que servem: não escolhe', () => {
    const twice = (key: string) => [
      named(`${key}1`, '2026-10-10', 15_000, key),
      named(`${key}2`, '2026-11-10', 15_000, key),
    ]
    expect(guessBillSeries([rent], twice('sol')).get('a')?.nameKey).toBe('sol')
    expect(guessBillSeries([rent], [...twice('sol'), ...twice('lua')]).size).toBe(0)
  })
})
