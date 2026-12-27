import { isCents, isLocalDate, sumCents } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { fixtureInsightsInput } from './fixtures.ts'

describe('fixtureInsightsInput', () => {
  const input = fixtureInsightsInput('2026-12-17')

  it('é determinístico', () => {
    expect(fixtureInsightsInput('2026-12-17')).toEqual(input)
  })

  it('valores em centavos inteiros e datas válidas', () => {
    for (const row of input.rows) {
      expect(isCents(row.amountCents), row.id).toBe(true)
      expect(isLocalDate(row.occurredOn), row.id).toBe(true)
    }
  })

  it('ids únicos e referências que existem', () => {
    const ids = new Set(input.rows.map((r) => r.id))
    expect(ids.size).toBe(input.rows.length)
    const accounts = new Set(input.accounts.map((a) => a.id))
    const categories = new Set(input.categories.map((c) => c.id))
    for (const row of input.rows) {
      expect(accounts.has(row.accountId), row.id).toBe(true)
      if (row.categoryId !== null) expect(categories.has(row.categoryId), row.id).toBe(true)
    }
    for (const link of input.reimbursements) {
      expect(ids.has(link.expenseTransactionId)).toBe(true)
      if (link.settledTransactionId !== null) expect(ids.has(link.settledTransactionId)).toBe(true)
    }
  })

  it('cada transferência fecha em zero', () => {
    const byTransfer = Map.groupBy(
      input.rows.filter((r) => r.transferId !== null),
      (r) => r.transferId,
    )
    expect(byTransfer.size).toBeGreaterThan(0)
    for (const [, pair] of byTransfer) {
      expect(pair).toHaveLength(2)
      expect(sumCents(pair.map((r) => r.amountCents))).toBe(0)
    }
  })

  it('só parcela fica depois de hoje', () => {
    const future = input.rows.filter((r) => r.occurredOn > input.today)
    expect(future.length).toBeGreaterThan(0)
    for (const row of future) expect(row.installmentGroupId, row.id).toBe('grp-tv')
  })

  it('os ajustes acham as categorias pelo nome', () => {
    expect(input.settings.salaryCategoryIds).toEqual(['cat-salario'])
    expect(input.settings.feeCategoryIds).toEqual(['cat-juros'])
    expect(input.firstActivity).toBe('2026-09-02')
  })

  it('funciona na virada do ano', () => {
    const january = fixtureInsightsInput('2027-01-04')
    expect(january.firstActivity).toBe('2026-10-02')
    expect(january.rows.every((r) => isLocalDate(r.occurredOn))).toBe(true)
  })
})
