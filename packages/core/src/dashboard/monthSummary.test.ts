import { describe, expect, it } from 'vitest'

import type { DashboardRow } from './flows.ts'
import { monthSummary, type MonthSummaryInput } from './monthSummary.ts'

let seq = 0
function row(
  amountCents: number,
  categoryId: string | null,
  occurredOn = '2026-12-05',
  transferId: string | null = null,
): DashboardRow {
  seq += 1
  return {
    id: `t${String(seq)}`,
    accountId: 'conta',
    categoryId,
    amountCents,
    occurredOn,
    transferId,
  }
}

const categories: MonthSummaryInput['categories'] = [
  { id: 'casa', kind: 'expense', parentId: null },
  { id: 'luz', kind: 'expense', parentId: 'casa' },
  { id: 'mercado', kind: 'expense', parentId: null },
  { id: 'lazer', kind: 'expense', parentId: null },
  { id: 'saude', kind: 'expense', parentId: null },
  { id: 'salario', kind: 'income', parentId: null },
]

describe('monthSummary', () => {
  it('soma gasto e receita do mês, sem transferência e sem outros meses', () => {
    const summary = monthSummary({
      month: '2026-12',
      transactions: [
        row(-10000, 'mercado'),
        row(500000, 'salario'),
        row(-20000, null, '2026-12-06', 'tr-1'),
        row(-99999, 'mercado', '2026-11-30'),
      ],
      categories,
      budgets: [],
      reimbursements: [],
    })
    expect(summary).toMatchObject({
      month: '2026-12',
      spentCents: 10000,
      incomeCents: 500000,
      resultCents: 490000,
      uncategorizedCents: 0,
    })
  })

  it('top 3 por categoria de primeiro nível, com a filha somada na mãe', () => {
    const summary = monthSummary({
      month: '2026-12',
      transactions: [
        row(-3000, 'luz'),
        row(-2500, 'casa'),
        row(-5000, 'mercado'),
        row(-1000, 'lazer'),
        row(-500, 'saude'),
        row(-700, null),
      ],
      categories,
      budgets: [],
      reimbursements: [],
    })
    expect(summary.topCategories).toEqual([
      { categoryId: 'casa', spentCents: 5500 },
      { categoryId: 'mercado', spentCents: 5000 },
      { categoryId: 'lazer', spentCents: 1000 },
    ])
    expect(summary.uncategorizedCents).toBe(700)
  })

  it('reembolso a receber sai do gasto', () => {
    const lunch = row(-6000, 'mercado')
    const summary = monthSummary({
      month: '2026-12',
      transactions: [lunch],
      categories,
      budgets: [],
      reimbursements: [
        { expenseTransactionId: lunch.id, amountCents: 2000, settledTransactionId: null },
      ],
    })
    expect(summary.spentCents).toBe(4000)
  })

  it('só traz os tetos em 80% ou mais', () => {
    const summary = monthSummary({
      month: '2026-12',
      transactions: [row(-8500, 'mercado'), row(-1000, 'lazer'), row(-12000, 'saude')],
      categories,
      budgets: [
        { categoryId: 'mercado', month: '2026-10', plannedCents: 10000 },
        { categoryId: 'lazer', month: '2026-12', plannedCents: 10000 },
        { categoryId: 'saude', month: '2026-12', plannedCents: 10000 },
      ],
      reimbursements: [],
    })
    expect(summary.budgetAlerts.map((b) => [b.categoryId, b.level])).toEqual([
      ['saude', 'over'],
      ['mercado', 'warning'],
    ])
  })

  it('mês vazio dá tudo zero', () => {
    const summary = monthSummary({
      month: '2026-12',
      transactions: [],
      categories,
      budgets: [],
      reimbursements: [],
    })
    expect(summary).toEqual({
      month: '2026-12',
      spentCents: 0,
      incomeCents: 0,
      resultCents: 0,
      topCategories: [],
      uncategorizedCents: 0,
      budgetAlerts: [],
    })
  })
})
