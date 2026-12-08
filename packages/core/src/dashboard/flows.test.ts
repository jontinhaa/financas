import { describe, expect, it } from 'vitest'

import { averageCents, toFlows, totalsOf, type DashboardRow } from './flows.ts'

const KINDS = new Map([
  ['mercado', 'expense' as const],
  ['salario', 'income' as const],
])

let seq = 0
const row = (amountCents: number, extra: Partial<DashboardRow> = {}): DashboardRow => ({
  id: `t${String(++seq)}`,
  accountId: 'conta',
  categoryId: null,
  amountCents,
  occurredOn: '2026-12-05',
  transferId: null,
  ...extra,
})

describe('toFlows', () => {
  it('saída vira gasto positivo e entrada vira receita', () => {
    const flows = toFlows([row(-3200), row(500000)], KINDS)
    expect(flows.map((f) => [f.kind, f.cents])).toEqual([
      ['expense', 3200],
      ['income', 500000],
    ])
  })

  it('transferência não conta', () => {
    expect(
      toFlows([row(-10000, { transferId: 'x' }), row(10000, { transferId: 'x' })], KINDS),
    ).toEqual([])
  })

  it('o tipo vem da categoria: entrada em categoria de gasto é estorno', () => {
    const flows = toFlows(
      [row(-5000, { categoryId: 'mercado' }), row(2000, { categoryId: 'mercado' })],
      KINDS,
    )
    expect(totalsOf(flows)).toEqual({ spentCents: 3000, incomeCents: 0 })
  })

  it('a parte que alguém vai devolver não conta como gasto', () => {
    const almoco = row(-12000, { id: 'almoco' })
    const flows = toFlows([almoco], KINDS, [
      { expenseTransactionId: 'almoco', amountCents: 4000, settledTransactionId: null },
      { expenseTransactionId: 'almoco', amountCents: 4000, settledTransactionId: null },
    ])
    expect(totalsOf(flows).spentCents).toBe(4000)
  })

  it('o Pix que quitou o reembolso não conta como receita', () => {
    const almoco = row(-12000, { id: 'almoco' })
    const pix = row(5000, { id: 'pix' })
    const flows = toFlows([almoco, pix], KINDS, [
      { expenseTransactionId: 'almoco', amountCents: 4000, settledTransactionId: 'pix' },
    ])
    expect(totalsOf(flows)).toEqual({ spentCents: 8000, incomeCents: 1000 })
  })

  it('gasto todo reembolsado some do painel', () => {
    const flows = toFlows([row(-4000, { id: 'cinema' })], KINDS, [
      { expenseTransactionId: 'cinema', amountCents: 4000, settledTransactionId: null },
    ])
    expect(flows).toEqual([])
  })

  it('reembolso nunca passa do próprio lançamento', () => {
    const flows = toFlows([row(-3000, { id: 'a' })], KINDS, [
      { expenseTransactionId: 'a', amountCents: 9000, settledTransactionId: null },
    ])
    expect(flows).toEqual([])
  })

  it('reembolso não desconta de um estorno', () => {
    const flows = toFlows([row(2000, { id: 'e', categoryId: 'mercado' })], KINDS, [
      { expenseTransactionId: 'e', amountCents: 1000, settledTransactionId: null },
    ])
    expect(flows.map((f) => f.cents)).toEqual([-2000])
  })

  it('Pix de quitação numa categoria de gasto não desconta o gasto de novo', () => {
    const almoco = row(-12000, { id: 'almoco', categoryId: 'mercado' })
    const pix = row(4000, { id: 'pix', categoryId: 'mercado' })
    const flows = toFlows([almoco, pix], KINDS, [
      { expenseTransactionId: 'almoco', amountCents: 4000, settledTransactionId: 'pix' },
    ])
    expect(totalsOf(flows)).toEqual({ spentCents: 8000, incomeCents: 0 })
  })

  it('a parte do Pix que sobra da quitação, numa categoria de gasto, ainda é estorno', () => {
    const flows = toFlows([row(5000, { id: 'pix', categoryId: 'mercado' })], KINDS, [
      { expenseTransactionId: 'x', amountCents: 4000, settledTransactionId: 'pix' },
    ])
    expect(flows.map((f) => [f.kind, f.cents])).toEqual([['expense', -1000]])
  })

  it('recusa valor que não é centavo inteiro', () => {
    expect(() => toFlows([row(10.5)], KINDS)).toThrow(TypeError)
  })
})

describe('averageCents', () => {
  it('arredonda para o centavo mais próximo e lista vazia dá zero', () => {
    expect(averageCents([100, 101])).toBe(101)
    expect(averageCents([100, 100, 101])).toBe(100)
    expect(averageCents([])).toBe(0)
    expect(Object.is(averageCents([-1, 0, 0]), 0)).toBe(true)
  })
})
