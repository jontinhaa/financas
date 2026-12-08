import { describe, expect, it } from 'vitest'

import {
  balancesByAccount,
  kindOfAmount,
  MAX_AMOUNT_CENTS,
  signedAmount,
  summarize,
  summarizeLedger,
} from './transaction.ts'

describe('signedAmount', () => {
  it('gasto fica negativo e receita positiva', () => {
    expect(signedAmount('expense', 3200)).toBe(-3200)
    expect(signedAmount('income', 3200)).toBe(3200)
  })

  it.each([0, -1, MAX_AMOUNT_CENTS + 1])('recusa %d', (v) => {
    expect(() => signedAmount('expense', v)).toThrow(RangeError)
  })

  it('recusa valor que não é centavo inteiro', () => {
    expect(() => signedAmount('income', 10.5)).toThrow(TypeError)
  })

  it('aceita o teto exato', () => {
    expect(signedAmount('expense', MAX_AMOUNT_CENTS)).toBe(-MAX_AMOUNT_CENTS)
  })
})

describe('kindOfAmount', () => {
  it('negativo é gasto, positivo é receita', () => {
    expect(kindOfAmount(-1)).toBe('expense')
    expect(kindOfAmount(1)).toBe('income')
  })

  it('zero não é lançamento', () => {
    expect(() => kindOfAmount(0)).toThrow(RangeError)
  })
})

describe('balancesByAccount', () => {
  it('soma saldo inicial e lançamentos de cada conta', () => {
    const balances = balancesByAccount(
      [
        { id: 'a', openingBalanceCents: 10000 },
        { id: 'b', openingBalanceCents: 0 },
        { id: 'c', openingBalanceCents: -500 },
      ],
      [
        { accountId: 'a', amountCents: -3200 },
        { accountId: 'a', amountCents: 150000 },
        { accountId: 'b', amountCents: -1 },
        { accountId: 'fora', amountCents: 999 },
      ],
    )
    expect(Object.fromEntries(balances)).toEqual({ a: 156800, b: -1, c: -500 })
  })
})

describe('summarize', () => {
  it('separa entradas e saídas e calcula o resultado', () => {
    expect(summarize([-3200, 150000, -800, 1])).toEqual({
      incomeCents: 150001,
      expenseCents: 4000,
      netCents: 146001,
    })
  })

  it('sem lançamentos dá tudo zero, sem -0', () => {
    const summary = summarize([])
    expect(Object.is(summary.expenseCents, 0)).toBe(true)
    expect(summary).toEqual({ incomeCents: 0, expenseCents: 0, netCents: 0 })
  })
})

describe('summarizeLedger', () => {
  it('deixa a transferência fora de entradas e saídas', () => {
    expect(
      summarizeLedger([
        { amountCents: -3200, transferId: null },
        { amountCents: 500000, transferId: null },
        { amountCents: -120000, transferId: 'pagamento-da-fatura' },
        { amountCents: 120000, transferId: 'pagamento-da-fatura' },
      ]),
    ).toEqual({ incomeCents: 500000, expenseCents: 3200, netCents: 496800 })
  })
})
