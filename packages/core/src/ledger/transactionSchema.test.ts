import { describe, expect, it } from 'vitest'

import { MAX_AMOUNT_CENTS } from './transaction.ts'
import { openingBalanceSchema, transactionInputSchema } from './transactionSchema.ts'

describe('transactionInputSchema', () => {
  const valid = {
    accountId: '0b7c2f1e-5d4a-4c3b-9a8f-1e2d3c4b5a69',
    categoryId: null,
    amountCents: -3200,
    occurredOn: '2026-12-07',
    description: '  Almoço  ',
  }

  it('aceita entrada válida e apara a descrição', () => {
    expect(transactionInputSchema.parse(valid)).toEqual({ ...valid, description: 'Almoço' })
  })

  it.each([
    ['valor zero', { amountCents: 0 }],
    ['valor fracionado', { amountCents: 10.5 }],
    ['valor acima do teto', { amountCents: -(MAX_AMOUNT_CENTS + 1) }],
    ['data inexistente', { occurredOn: '2026-02-30' }],
    ['data antes de 2000', { occurredOn: '1999-12-31' }],
    ['descrição só com espaços', { description: '   ' }],
    ['descrição longa demais', { description: 'a'.repeat(201) }],
    ['conta que não é UUID', { accountId: 'conta-1' }],
    ['campo a mais', { userId: '0b7c2f1e-5d4a-4c3b-9a8f-1e2d3c4b5a69' }],
  ])('recusa %s', (_, patch) => {
    expect(transactionInputSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
  })
})

describe('openingBalanceSchema', () => {
  it('aceita zero e negativo', () => {
    expect(openingBalanceSchema.parse(0)).toBe(0)
    expect(openingBalanceSchema.parse(-5000)).toBe(-5000)
  })

  it('recusa fração e valor acima do teto', () => {
    expect(openingBalanceSchema.safeParse(0.5).success).toBe(false)
    expect(openingBalanceSchema.safeParse(MAX_AMOUNT_CENTS + 1).success).toBe(false)
  })
})
