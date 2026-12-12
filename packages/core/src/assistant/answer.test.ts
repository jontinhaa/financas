import { describe, expect, it } from 'vitest'

import type { DashboardRow } from '../dashboard/flows.ts'
import {
  answerQuestion,
  findCategory,
  questionRange,
  type Answer,
  type AnswerData,
} from './answer.ts'
import { renderAnswer } from './answerTexts.ts'
import type { Question } from './question.ts'

let seq = 0
function row(
  amountCents: number,
  categoryId: string | null,
  occurredOn = '2026-12-05',
): DashboardRow {
  seq += 1
  return {
    id: `t${String(seq)}`,
    accountId: 'inter',
    categoryId,
    amountCents,
    occurredOn,
    transferId: null,
  }
}

const categories: AnswerData['categories'] = [
  { id: 'mercado', name: 'Mercado', kind: 'expense', parentId: null, archivedAt: null },
  { id: 'casa', name: 'Casa', kind: 'expense', parentId: null, archivedAt: null },
  { id: 'luz', name: 'Conta de luz', kind: 'expense', parentId: 'casa', archivedAt: null },
  { id: 'delivery', name: 'Delivery', kind: 'expense', parentId: null, archivedAt: null },
  { id: 'lazer', name: 'Lazer', kind: 'expense', parentId: null, archivedAt: null },
  {
    id: 'lazer-velho',
    name: 'Lazer antigo',
    kind: 'expense',
    parentId: null,
    archivedAt: '2026-01-01',
  },
  { id: 'salario', name: 'Salário', kind: 'income', parentId: null, archivedAt: null },
]

const data: AnswerData = {
  today: '2026-12-10',
  categories,
  transactions: [
    row(-12000, 'mercado'),
    row(-8000, 'mercado', '2026-12-08'),
    row(1500, 'mercado', '2026-12-09'), // estorno
    row(-9000, 'luz'),
    row(-4000, 'delivery'),
    row(500000, 'salario'),
    row(-15000, 'mercado', '2026-11-20'),
    row(-3000, 'delivery', '2026-11-21'),
  ],
  budgets: [
    { categoryId: 'mercado', month: '2026-10', plannedCents: 20000 },
    { categoryId: 'delivery', month: '2026-12', plannedCents: 10000 },
  ],
  reimbursements: [],
  balances: {
    accounts: [
      { id: 'inter', openingBalanceCents: 100000 },
      { id: 'cartao', openingBalanceCents: 0 },
    ],
    rows: [
      { accountId: 'inter', amountCents: 50000 },
      { accountId: 'cartao', amountCents: -30000 },
    ],
  },
}

const ask = (q: Question) => answerQuestion(q, data)
const money = (cents: number) =>
  `R$ ${String(Math.trunc(cents / 100))},${String(Math.abs(cents) % 100).padStart(2, '0')}`
const names = new Map(categories.map((c) => [c.id, c.name]))
const render = (a: Answer) =>
  renderAnswer(a, { today: data.today, money, categoryName: (id) => names.get(id) ?? '?' })

describe('answerQuestion', () => {
  it('gasto numa categoria: estorno desconta, subcategoria soma na mãe', () => {
    expect(ask({ intent: 'spent_category', month: '2026-12', categoryHint: 'mercado' })).toEqual({
      kind: 'spent_category',
      month: '2026-12',
      categoryId: 'mercado',
      spentCents: 18500,
    })
    expect(ask({ intent: 'spent_category', month: '2026-12', categoryHint: 'casa' })).toMatchObject(
      {
        spentCents: 9000,
      },
    )
  })

  it('total gasto, receita e saldo', () => {
    expect(ask({ intent: 'spent_total', month: '2026-12', categoryHint: null })).toMatchObject({
      spentCents: 31500,
    })
    expect(ask({ intent: 'income_total', month: '2026-12', categoryHint: null })).toMatchObject({
      incomeCents: 500000,
    })
    expect(ask({ intent: 'balance', month: '2026-12', categoryHint: null })).toEqual({
      kind: 'balance',
      totalCents: 120000,
      accounts: 2,
    })
  })

  it('orçamento: teto herdado de meses antes, filtro pela categoria', () => {
    const all = ask({ intent: 'budget_status', month: '2026-12', categoryHint: null })
    expect(all.kind === 'budget_status' && all.items.map((i) => [i.categoryId, i.percent])).toEqual(
      [
        ['mercado', 92],
        ['delivery', 40],
      ],
    )
    const one = ask({ intent: 'budget_status', month: '2026-12', categoryHint: 'delivery' })
    expect(one.kind === 'budget_status' && one.items.length).toBe(1)
  })

  it('compara com o mês anterior', () => {
    expect(
      ask({ intent: 'compare_last_month', month: '2026-12', categoryHint: 'mercado' }),
    ).toEqual({
      kind: 'compare_last_month',
      month: '2026-12',
      categoryId: 'mercado',
      currentCents: 18500,
      previousCents: 15000,
    })
  })

  it('categoria que não existe, ambígua e mês futuro', () => {
    expect(ask({ intent: 'spent_category', month: '2026-12', categoryHint: 'pet' })).toEqual({
      kind: 'category_not_found',
      hint: 'pet',
    })
    expect(
      ask({ intent: 'spent_category', month: '2026-12', categoryHint: 'conta' }),
    ).toMatchObject({
      kind: 'spent_category',
      categoryId: 'luz',
    })
    expect(ask({ intent: 'spent_total', month: '2027-01', categoryHint: null })).toEqual({
      kind: 'future_month',
      month: '2027-01',
    })
  })

  it('o total geral ignora categoria que não existe', () => {
    expect(ask({ intent: 'spent_total', month: '2026-12', categoryHint: 'pet' })).toMatchObject({
      kind: 'spent_total',
    })
  })
})

describe('findCategory', () => {
  it('nome igual, plural, sem acento; arquivada e de receita ficam de fora', () => {
    expect(findCategory('MERCADOS', categories)).toEqual({ ok: true, id: 'mercado' })
    expect(findCategory('lazer', categories)).toEqual({ ok: true, id: 'lazer' })
    expect(findCategory('salario', categories).ok).toBe(false)
  })

  it('mais de uma parecida pede para escolher', () => {
    const two = [
      ...categories,
      {
        id: 'mercado-pet',
        name: 'Mercado pet',
        kind: 'expense' as const,
        parentId: null,
        archivedAt: null,
      },
    ]
    expect(findCategory('merc', two)).toMatchObject({
      ok: false,
      answer: { kind: 'category_ambiguous', categoryIds: ['mercado', 'mercado-pet'] },
    })
  })
})

describe('questionRange', () => {
  it('o mês, e o anterior quando compara', () => {
    expect(questionRange({ intent: 'spent_total', month: '2026-12', categoryHint: null })).toEqual({
      first: '2026-12-01',
      nextFirst: '2027-01-01',
    })
    expect(
      questionRange({ intent: 'compare_last_month', month: '2026-01', categoryHint: null }),
    ).toEqual({ first: '2025-12-01', nextFirst: '2026-02-01' })
  })
})

describe('renderAnswer', () => {
  const numeric: Answer[] = [
    { kind: 'spent_category', month: '2026-12', categoryId: 'mercado', spentCents: 18500 },
    { kind: 'spent_category', month: '2026-11', categoryId: 'mercado', spentCents: 0 },
    { kind: 'spent_total', month: '2025-11', spentCents: 31500 },
    { kind: 'income_total', month: '2026-12', incomeCents: 500000 },
    { kind: 'balance', totalCents: 120000, accounts: 1 },
    { kind: 'budget_status', month: '2026-12', items: [], categoryId: null },
    {
      kind: 'budget_status',
      month: '2026-12',
      categoryId: null,
      items: [
        {
          categoryId: 'mercado',
          plannedCents: 20000,
          spentCents: 25000,
          leftCents: -5000,
          percent: 125,
          level: 'over',
        },
      ],
    },
    {
      kind: 'compare_last_month',
      month: '2026-12',
      categoryId: null,
      currentCents: 100,
      previousCents: 300,
    },
    {
      kind: 'compare_last_month',
      month: '2026-12',
      categoryId: 'mercado',
      currentCents: 300,
      previousCents: 100,
    },
    { kind: 'future_month', month: '2027-01' },
  ]

  const at = (index: number): Answer => {
    const answer = numeric[index]
    if (answer === undefined) throw new Error(`sem resposta ${String(index)}`)
    return answer
  }

  it('fala com o número e o caminho', () => {
    expect(render(at(0))).toBe(
      'Em dezembro, foram R$ 185,00 com Mercado até agora. O detalhe está no painel do mês.',
    )
    expect(render(at(2))).toBe(
      'Em novembro de 2025, você gastou R$ 315,00 no total. O painel do mês mostra por categoria.',
    )
    expect(render(at(6))).toContain('Mercado: 125% do teto (passou R$ 50,00)')
    expect(render(at(7))).toBe(
      'Em dezembro, R$ 1,00; em novembro, R$ 3,00. São R$ 2,00 a menos, mandou bem.',
    )
    expect(
      render({
        kind: 'category_ambiguous',
        hint: 'merc',
        categoryIds: ['mercado', 'lazer', 'casa'],
      }),
    ).toBe('"merc" pode ser Mercado, Lazer ou Casa. Com o nome inteiro da categoria, eu respondo.')
  })

  it('segue as regras de voz: um emoji no máximo, sempre um número, nunca bronca', () => {
    const scolding = /culpa|vergonha|irrespons|absurd|descontrol|de novo, |pare de|você precisa/i
    for (const answer of numeric) {
      const text = render(answer)
      expect(text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0).toBeLessThanOrEqual(1)
      expect(text).toMatch(/\d/)
      expect(text).not.toMatch(scolding)
    }
  })
})

describe('onde mais gastei (ADR 0021)', () => {
  it('só categorias de cima, da maior para a menor, com o total do mês', () => {
    expect(ask({ intent: 'top_categories', month: '2026-12', categoryHint: null })).toEqual({
      kind: 'top_categories',
      month: '2026-12',
      items: [
        { categoryId: 'mercado', spentCents: 18500 },
        { categoryId: 'casa', spentCents: 9000 },
        { categoryId: 'delivery', spentCents: 4000 },
      ],
      spentCents: 31500,
    })
  })

  it('texto: três linhas com valor e fatia do total', () => {
    const text = render(ask({ intent: 'top_categories', month: '2026-12', categoryHint: null }))
    expect(text).toBe(
      'Dezembro, onde mais foi dinheiro:\n1. Mercado: R$ 185,00 (58%)\n2. Casa: R$ 90,00 (28%)\n3. Delivery: R$ 40,00 (12%)\nO painel do mês mostra o resto.',
    )
  })

  it('mês sem gasto: diz que não tem, com o número', () => {
    const text = render(ask({ intent: 'top_categories', month: '2026-10', categoryHint: null }))
    expect(text).toBe(
      'Em outubro, nenhum gasto com categoria ainda: R$ 0,00. Quando lançar, eu conto onde foi.',
    )
  })
})
