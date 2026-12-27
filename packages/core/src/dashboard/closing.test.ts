import { describe, expect, it } from 'vitest'

import {
  closingTargetMonth,
  expenseCountByCategory,
  monthClosing,
  suggestBudgets,
  suggestFocus,
} from './closing.ts'
import type { Flow } from './flows.ts'

const parents = new Map<string, string | null>([
  ['mercado', null],
  ['delivery', null],
  ['ifood', 'delivery'],
  ['lazer', null],
  ['salario', null],
])
const spend = (categoryId: string, cents: number, occurredOn = '2026-11-10'): Flow => ({
  occurredOn,
  accountId: 'conta',
  categoryId,
  kind: 'expense',
  cents,
})
const tx = (categoryId: string, amountCents: number, transferId: string | null = null) => ({
  categoryId,
  amountCents,
  transferId,
})
const income = (cents: number): Flow => ({
  occurredOn: '2026-11-05',
  accountId: 'conta',
  categoryId: 'salario',
  kind: 'income',
  cents,
})

const november = [
  income(500000),
  spend('mercado', 82000),
  spend('delivery', 4000),
  spend('ifood', 4500),
  spend('ifood', 5000),
  spend('delivery', 4000),
  spend('ifood', 4500),
  spend('delivery', 4000),
  spend('lazer', 30000),
]
const budgets = [
  { categoryId: 'mercado', month: '2026-09', plannedCents: 90000 },
  { categoryId: 'delivery', month: '2026-09', plannedCents: 15000 },
]
const history = [
  { month: '2026-09', flows: [spend('lazer', 20000, '2026-09-10')] },
  { month: '2026-10', flows: [spend('lazer', 40000, '2026-10-10')] },
]

describe('monthClosing', () => {
  const closing = monthClosing({ month: '2026-11', flows: november, history, budgets, parents })

  it('soma o mês e a sobra', () => {
    expect(closing.spentCents).toBe(138000)
    expect(closing.incomeCents).toBe(500000)
    expect(closing.leftoverCents).toBe(362000)
  })

  it('compara com o teto e, sem teto, com a média dos meses anteriores', () => {
    expect(closing.wentOff).toEqual([
      {
        categoryId: 'delivery',
        spentCents: 26000,
        referenceCents: 15000,
        reference: 'budget',
        diffCents: 11000,
      },
    ])
    expect(closing.wentWell.map((l) => [l.categoryId, l.reference, l.diffCents])).toEqual([
      ['mercado', 'budget', -8000],
    ])
    // Lazer: 30000 contra a média de 30000, nem fugiu nem deu certo.
    expect(closing.plannedCents).toBe(105000)
    expect(closing.planned).toBe('budget')
    // Mercado 82000 + delivery (com o iFood) 26000.
    expect(closing.comparedSpentCents).toBe(108000)
  })

  it('sem teto e sem histórico, não inventa comparação', () => {
    const empty = monthClosing({
      month: '2026-11',
      flows: november,
      history: [],
      budgets: [],
      parents,
    })
    expect(empty.wentOff).toEqual([])
    expect(empty.wentWell).toEqual([])
    expect(empty.plannedCents).toBeNull()
    expect(empty.planned).toBeNull()
    expect(empty.comparedSpentCents).toBe(138000)
  })

  it('mês sem sobra fica negativo', () => {
    const tight = monthClosing({
      month: '2026-11',
      flows: [income(10000), spend('mercado', 15000)],
      history,
      budgets,
      parents,
    })
    expect(tight.leftoverCents).toBe(-5000)
  })
})

describe('suggestBudgets', () => {
  const closed = [
    { month: '2026-09', flows: [spend('mercado', 95000), spend('delivery', 20000)] },
    { month: '2026-10', flows: [spend('mercado', 93000), spend('delivery', 20500)] },
    { month: '2026-11', flows: november },
  ]

  it('propõe a média arredondada para cima em R$ 10, só onde a diferença pesa', () => {
    // Mercado: média 90000, teto 90000, sem mudança. Delivery: média 22167 → 23000.
    expect(suggestBudgets('2026-12', closed, budgets, parents)).toEqual([
      {
        categoryId: 'delivery',
        currentCents: 15000,
        suggestedCents: 23000,
        averageCents: 22167,
      },
    ])
  })

  it('não sugere teto que o mês novo já estourou', () => {
    const spent = new Map([['delivery', 23001]])
    expect(suggestBudgets('2026-12', closed, budgets, parents, spent)).toEqual([])
    spent.set('delivery', 23000)
    expect(suggestBudgets('2026-12', closed, budgets, parents, spent)).toHaveLength(1)
  })

  it('ignora diferença de até R$ 20 ou de até 10%', () => {
    const near = [{ categoryId: 'delivery', month: '2026-09', plannedCents: 21500 }]
    expect(suggestBudgets('2026-12', closed, near, parents)).toEqual([])
  })

  it('sem meses fechados ou sem teto, nada', () => {
    expect(suggestBudgets('2026-12', [], budgets, parents)).toEqual([])
    expect(suggestBudgets('2026-12', closed, [], parents)).toEqual([])
  })
})

describe('suggestFocus', () => {
  it('sugere a categoria que mais fugiu, com as vezes menos 2', () => {
    const closing = monthClosing({ month: '2026-11', flows: november, history, budgets, parents })
    const counts = expenseCountByCategory(
      november.filter((f) => f.kind === 'expense').map((f) => tx(f.categoryId ?? '', -f.cents)),
      parents,
    )
    expect(suggestFocus(closing, counts, parents)).toEqual({
      categoryId: 'delivery',
      lastCount: 6,
      maxCount: 4,
    })
  })

  it('sem nada que fugiu, a categoria de cima mais frequente, com mínimo 1', () => {
    const flows = [spend('lazer', 1000), spend('mercado', 500), spend('mercado', 700)]
    const closing = monthClosing({ month: '2026-11', flows, history: [], budgets: [], parents })
    const counts = expenseCountByCategory(
      [tx('lazer', -1000), tx('mercado', -500), tx('mercado', -700)],
      parents,
    )
    expect(suggestFocus(closing, counts, parents)).toEqual({
      categoryId: 'mercado',
      lastCount: 2,
      maxCount: 1,
    })
  })

  it('mês sem gasto não sugere foco', () => {
    const closing = monthClosing({ month: '2026-11', flows: [], history: [], budgets: [], parents })
    expect(suggestFocus(closing, new Map(), parents)).toBeNull()
  })
})

describe('expenseCountByCategory e closingTargetMonth', () => {
  it('conta a filha na mãe e ignora estorno e transferência', () => {
    const counts = expenseCountByCategory(
      [tx('ifood', -100), tx('ifood', 50), tx('ifood', -70, 'transf'), tx('ifood', -90)],
      parents,
    )
    expect(counts.get('ifood')).toBe(2)
    expect(counts.get('delivery')).toBe(2)
  })

  it('o fechamento de novembro prepara dezembro', () => {
    expect(closingTargetMonth('2026-11')).toBe('2026-12')
  })
})
