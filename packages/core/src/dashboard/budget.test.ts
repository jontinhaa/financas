import { describe, expect, it } from 'vitest'

import { budgetProgress, effectiveBudgets, spendingByCategory } from './budget.ts'
import type { Flow } from './flows.ts'

const spend = (categoryId: string | null, cents: number): Flow => ({
  occurredOn: '2026-12-05',
  accountId: 'conta',
  categoryId,
  kind: 'expense',
  cents,
})

describe('effectiveBudgets', () => {
  it('o teto vale do mês em que foi definido em diante, até mudar', () => {
    const rows = [
      { categoryId: 'mercado', month: '2026-10', plannedCents: 80000 },
      { categoryId: 'mercado', month: '2026-12', plannedCents: 90000 },
      { categoryId: 'lazer', month: '2027-01', plannedCents: 20000 },
    ]
    expect(effectiveBudgets('2026-11', rows)).toEqual(new Map([['mercado', 80000]]))
    expect(effectiveBudgets('2026-12', rows)).toEqual(new Map([['mercado', 90000]]))
    expect(effectiveBudgets('2027-02', rows).get('lazer')).toBe(20000)
  })

  it('teto zero tira o teto dali em diante', () => {
    const rows = [
      { categoryId: 'mercado', month: '2026-10', plannedCents: 80000 },
      { categoryId: 'mercado', month: '2026-12', plannedCents: 0 },
    ]
    expect(effectiveBudgets('2026-12', rows).size).toBe(0)
    expect(effectiveBudgets('2026-11', rows).get('mercado')).toBe(80000)
  })
})

describe('spendingByCategory', () => {
  it('soma a subcategoria também na categoria de cima e ignora sem categoria', () => {
    const parents = new Map<string, string | null>([
      ['casa', null],
      ['luz', 'casa'],
    ])
    const spent = spendingByCategory(
      [
        spend('luz', 15000),
        spend('casa', 5000),
        spend(null, 999),
        { ...spend('casa', 1), kind: 'income' },
      ],
      parents,
    )
    expect(spent).toEqual(
      new Map([
        ['luz', 15000],
        ['casa', 20000],
      ]),
    )
  })
})

describe('budgetProgress', () => {
  it('avisa em 80% e em 100%, do mais apertado para o mais folgado', () => {
    const budgets = new Map([
      ['a', 10000],
      ['b', 10000],
      ['c', 10000],
      ['d', 10000],
    ])
    const spent = new Map([
      ['a', 7999],
      ['b', 8000],
      ['c', 10000],
    ])
    const items = budgetProgress(budgets, spent)
    expect(items.map((i) => [i.categoryId, i.percent, i.level])).toEqual([
      ['c', 100, 'over'],
      ['b', 80, 'warning'],
      // 79,99%: mostra 80%, mas o aviso só vem com 80% de verdade.
      ['a', 80, 'ok'],
      ['d', 0, 'ok'],
    ])
    expect(items[0]?.leftCents).toBe(0)
  })

  it('passou do teto: falta negativa e percentual acima de 100', () => {
    const [item] = budgetProgress(new Map([['a', 10000]]), new Map([['a', 12550]]))
    expect(item).toMatchObject({ percent: 126, leftCents: -2550, level: 'over' })
  })

  it('estorno maior que as compras conta como gasto zero', () => {
    const [item] = budgetProgress(new Map([['a', 10000]]), new Map([['a', -500]]))
    expect(item).toMatchObject({ spentCents: 0, percent: 0, level: 'ok' })
  })
})
