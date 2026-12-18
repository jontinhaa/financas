import { describe, expect, it } from 'vitest'

import type { Account, Category, Transaction } from '../../ledger/domain/types.ts'
import {
  buildInsightsInput,
  firstActivityOf,
  toInsightRow,
  toSeriesRows,
} from './buildInsightsInput.ts'

const account: Account = {
  id: 'a1',
  name: 'Cartão',
  kind: 'credit_card',
  openingBalanceCents: 0,
  archivedAt: '2026-01-01T00:00:00Z',
  card: { closingDay: 3, dueDay: 10, limitCents: null },
}

const categories: Category[] = [
  { id: 'c1', name: 'Salário', kind: 'income', parentId: null, archivedAt: null },
  {
    id: 'c2',
    name: 'Juros e tarifas do cartão',
    kind: 'expense',
    parentId: null,
    archivedAt: null,
  },
]

const parcel: Transaction = {
  id: 't1',
  accountId: 'a1',
  categoryId: null,
  amountCents: -1000,
  occurredOn: '2026-12-01',
  description: 'Loja 1/3',
  source: 'import',
  status: 'confirmed',
  createdAt: '2026-12-01T12:00:00Z',
  importId: 'i1',
  bankDescription: 'LOJA 1/3',
  tagIds: [],
  transferId: null,
  installment: { groupId: 'g1', number: 1, count: 3 },
}

describe('buildInsightsInput', () => {
  const input = buildInsightsInput({
    today: '2026-12-17',
    rows: [toInsightRow(parcel)],
    accounts: [account],
    categories,
    reimbursements: [
      {
        id: 'r1',
        expenseTransactionId: 't1',
        debtorName: 'Fulano',
        amountCents: 500,
        settledOn: null,
        settledTransactionId: null,
        createdAt: '2026-12-02T00:00:00Z',
      },
    ],
    recurring: [],
  })

  it('traduz a parcela e a conta arquivada', () => {
    expect(input.rows[0]).toMatchObject({
      installmentGroupId: 'g1',
      installmentNumber: 1,
      installmentCount: 3,
      bankDescription: 'LOJA 1/3',
    })
    expect(input.accounts[0]?.archived).toBe(true)
  })

  it('o reembolso vai sem o nome de quem deve', () => {
    expect(input.reimbursements).toEqual([
      { expenseTransactionId: 't1', amountCents: 500, settledTransactionId: null },
    ])
  })

  it('ajustes padrão pelas categorias da pessoa', () => {
    expect(input.settings.salaryCategoryIds).toEqual(['c1'])
    expect(input.settings.feeCategoryIds).toEqual(['c2'])
  })

  it('linhas do detector marcam o cartão', () => {
    expect(toSeriesRows([toInsightRow(parcel)], ['a1'])[0]).toMatchObject({
      onCard: true,
      installmentGroupId: 'g1',
    })
  })

  it('o primeiro lançamento sai das linhas, e os ajustes passados valem', () => {
    expect(input.firstActivity).toBe('2026-12-01')
    const later = { ...toInsightRow(parcel), id: 't2', occurredOn: '2026-12-09' }
    const early = { ...toInsightRow(parcel), id: 't0', occurredOn: '2025-03-04' }
    expect(firstActivityOf([later, early])).toBe('2025-03-04')
    expect(firstActivityOf([])).toBeNull()
    const settings = {
      salaryCategoryIds: [],
      smallExpenseMaxCents: 500,
      savingsYearlyRateBasisPoints: 1000,
      feeCategoryIds: [],
    }
    const custom = buildInsightsInput({
      today: '2026-12-17',
      rows: [],
      accounts: [],
      categories,
      reimbursements: [],
      recurring: [],
      settings,
    })
    expect(custom.settings).toBe(settings)
    expect(custom.firstActivity).toBeNull()
  })
})
