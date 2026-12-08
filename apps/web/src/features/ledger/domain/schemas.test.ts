import { describe, expect, it } from 'vitest'

import { fieldErrors } from '../../../lib/form.ts'
import { accountFormSchema, categoryFormSchema, transactionFormSchema } from './schemas.ts'

const ACCOUNT = '0b7c2f1e-5d4a-4c3b-9a8f-1e2d3c4b5a69'
const CATEGORY = '1c8d3a2f-6e5b-4d4c-8b9a-2f3e4d5c6b7a'

function errorsOf(result: { success: boolean; error?: unknown }) {
  if (result.success) return {}
  return fieldErrors(result.error as Parameters<typeof fieldErrors>[0])
}

describe('accountFormSchema', () => {
  it('saldo vazio vale zero; nome é aparado', () => {
    expect(
      accountFormSchema.parse({ name: ' Inter ', kind: 'checking', openingBalance: '' }),
    ).toEqual({
      name: 'Inter',
      kind: 'checking',
      openingBalanceCents: 0,
    })
  })

  it('aceita saldo negativo e com milhar', () => {
    expect(
      accountFormSchema.parse({ name: 'Itaú', kind: 'checking', openingBalance: '-1.234,56' })
        .openingBalanceCents,
    ).toBe(-123456)
  })

  it('recusa nome vazio, tipo desconhecido e valor ilegível', () => {
    const errors = errorsOf(
      accountFormSchema.safeParse({ name: '  ', kind: 'bitcoin', openingBalance: '12,345' }),
    )
    expect(Object.keys(errors).sort()).toEqual(['kind', 'name', 'openingBalance'])
  })

  it('recusa saldo acima de R$ 1 bilhão', () => {
    const errors = errorsOf(
      accountFormSchema.safeParse({ name: 'X', kind: 'cash', openingBalance: '1.000.000.000,01' }),
    )
    expect(errors.openingBalance).toMatch(/1 bilhão/)
  })
})

describe('categoryFormSchema', () => {
  it('mãe vazia vira null', () => {
    expect(categoryFormSchema.parse({ name: 'Pets', kind: 'expense', parentId: '' })).toEqual({
      name: 'Pets',
      kind: 'expense',
      parentId: null,
    })
  })

  it('mãe precisa ser um id', () => {
    expect(
      errorsOf(categoryFormSchema.safeParse({ name: 'Pets', kind: 'expense', parentId: 'x' })),
    ).toHaveProperty('parentId')
  })
})

describe('transactionFormSchema', () => {
  const valid = {
    kind: 'expense',
    amount: '32,50',
    description: ' Almoço ',
    occurredOn: '2026-12-07',
    accountId: ACCOUNT,
    categoryId: CATEGORY,
  }

  it('gasto vira negativo, receita positivo', () => {
    expect(transactionFormSchema.parse(valid)).toEqual({
      accountId: ACCOUNT,
      categoryId: CATEGORY,
      amountCents: -3250,
      occurredOn: '2026-12-07',
      description: 'Almoço',
    })
    expect(transactionFormSchema.parse({ ...valid, kind: 'income' }).amountCents).toBe(3250)
  })

  it('sem categoria vira null', () => {
    expect(transactionFormSchema.parse({ ...valid, categoryId: '' }).categoryId).toBeNull()
  })

  it.each([
    ['amount', { amount: '' }, 'Informe o valor.'],
    ['amount', { amount: '0' }, 'O valor precisa ser maior que zero.'],
    ['amount', { amount: '-5' }, /sem sinal/],
    ['amount', { amount: 'abc' }, /não reconhecido/],
    ['description', { description: '   ' }, /Descreva/],
    ['occurredOn', { occurredOn: '2026-02-30' }, 'Escolha uma data válida.'],
    ['occurredOn', { occurredOn: '1999-12-31' }, /antes de 2000/],
    ['accountId', { accountId: '' }, 'Escolha a conta.'],
  ])('erro em %s: %j', (field, patch, message) => {
    const errors = errorsOf(transactionFormSchema.safeParse({ ...valid, ...patch }))
    expect(errors[field]).toMatch(message)
  })
})
