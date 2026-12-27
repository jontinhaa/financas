import { describe, expect, it } from 'vitest'

import { fieldErrors } from '../../lib/fieldErrors.ts'
import {
  accountFormSchema,
  categoryFormSchema,
  newTransactionFormSchema,
  transactionFormSchema,
} from './schemas.ts'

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
      card: null,
    })
  })

  it('cartão: fechamento, vencimento e limite opcional', () => {
    expect(
      accountFormSchema.parse({
        name: 'Roxo',
        kind: 'credit_card',
        openingBalance: '-350,00',
        closingDay: '3',
        dueDay: '10',
        limit: '5.000,00',
      }),
    ).toEqual({
      name: 'Roxo',
      kind: 'credit_card',
      openingBalanceCents: -35000,
      card: { closingDay: 3, dueDay: 10, limitCents: 500000 },
    })
    // Sem o sinal de menos, a fatura em aberto continua sendo dívida.
    expect(
      accountFormSchema.parse({
        name: 'Roxo',
        kind: 'credit_card',
        openingBalance: '350,00',
        closingDay: '3',
        dueDay: '10',
        limit: '',
      }).openingBalanceCents,
    ).toBe(-35000)
    expect(
      accountFormSchema.parse({
        name: 'Roxo',
        kind: 'credit_card',
        openingBalance: '',
        closingDay: '31',
        dueDay: '8',
        limit: '',
      }).card,
    ).toEqual({ closingDay: 31, dueDay: 8, limitCents: null })
  })

  it('cartão sem dias, ou com os dois iguais, não passa', () => {
    expect(
      errorsOf(
        accountFormSchema.safeParse({
          name: 'Roxo',
          kind: 'credit_card',
          openingBalance: '',
          closingDay: '',
          dueDay: '',
        }),
      ),
    ).toEqual({
      closingDay: 'Escolha o dia do fechamento.',
      dueDay: 'Escolha o dia do vencimento.',
    })
    expect(
      errorsOf(
        accountFormSchema.safeParse({
          name: 'Roxo',
          kind: 'credit_card',
          openingBalance: '',
          closingDay: '10',
          dueDay: '10',
        }),
      ).dueDay,
    ).toMatch(/outro dia/)
  })

  it('conta comum ignora os campos do cartão', () => {
    expect(
      accountFormSchema.parse({
        name: 'Inter',
        kind: 'checking',
        openingBalance: '',
        closingDay: '3',
        dueDay: '10',
      }).card,
    ).toBeNull()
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

describe('newTransactionFormSchema', () => {
  const valid = {
    kind: 'expense',
    amount: '100,00',
    description: 'Geladeira',
    occurredOn: '2026-12-15',
    accountId: '3f9c1d2e-8a4b-4c6d-9e0f-1a2b3c4d5e6f',
    categoryId: '',
  }

  it('sem o campo, ou com 1, é à vista', () => {
    expect(newTransactionFormSchema.parse(valid).installments).toBe(1)
    expect(newTransactionFormSchema.parse({ ...valid, installments: '1' }).installments).toBe(1)
  })

  it('devolve a entrada do lançamento e o número de parcelas', () => {
    expect(newTransactionFormSchema.parse({ ...valid, installments: '3' })).toEqual({
      input: {
        accountId: valid.accountId,
        categoryId: null,
        amountCents: -10000,
        occurredOn: '2026-12-15',
        description: 'Geladeira',
      },
      installments: 3,
    })
  })

  it.each([
    [{ installments: '49' }, /de 1 a 48/],
    [{ installments: '3', kind: 'income' }, /só para gasto/],
    [{ installments: '3', amount: '0,02' }, /pelo menos R\$ 0,01/],
  ])('recusa %j', (patch, message) => {
    expect(
      errorsOf(newTransactionFormSchema.safeParse({ ...valid, ...patch })).installments,
    ).toMatch(message)
  })
})
