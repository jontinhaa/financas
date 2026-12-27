import { describe, expect, it } from 'vitest'

import type { DashboardRow } from '../dashboard/flows.ts'
import { answerQuestion, questionRange, type Answer, type AnswerData } from './answer.ts'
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
      // Novembro até o dia 10: nada ainda (o mercado de novembro foi no dia 20).
      previousToDateCents: 0,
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
        ['mercado', 93],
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
      label: null,
      currentCents: 18500,
      previousCents: 15000,
    })
  })

  it('categoria que não existe, ambígua e mês futuro', () => {
    const missing = ask({ intent: 'spent_category', month: '2026-12', categoryHint: 'pet' })
    expect(missing).toMatchObject({ kind: 'category_not_found', hint: 'pet' })
    // Sugere as categorias com mais gasto no mês, já como pergunta pronta.
    expect(
      missing.kind === 'category_not_found' &&
        missing.suggestions.map((o) => [o.label, o.question.subject]),
    ).toEqual([
      ['Mercado', { kind: 'category', id: 'mercado' }],
      ['Casa', { kind: 'category', id: 'casa' }],
      ['Delivery', { kind: 'category', id: 'delivery' }],
    ])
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

describe('pergunta de volta (ADR 0023)', () => {
  it('mais de uma parecida pede para escolher, com a pergunta pronta em cada opção', () => {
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
    const answer = answerQuestion(
      { intent: 'spent_category', month: '2026-12', categoryHint: 'merc' },
      { ...data, categories: two },
    )
    expect(answer.kind === 'clarify' && answer.options.map((o) => o.label)).toEqual([
      'Mercado',
      'Mercado pet',
    ])
    const picked = answer.kind === 'clarify' ? answer.options[0]?.question : undefined
    expect(picked && answerQuestion(picked, { ...data, categories: two })).toMatchObject({
      kind: 'spent_category',
      categoryId: 'mercado',
      spentCents: 18500,
    })
  })
})

describe('questionRange', () => {
  it('o mês, e o anterior quando compara ou mede o gasto', () => {
    expect(questionRange({ intent: 'income_total', month: '2026-12', categoryHint: null })).toEqual(
      {
        first: '2026-12-01',
        nextFirst: '2027-01-01',
      },
    )
    expect(questionRange({ intent: 'spent_total', month: '2026-12', categoryHint: null })).toEqual({
      first: '2026-11-01',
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
      label: null,
      currentCents: 100,
      previousCents: 300,
    },
    {
      kind: 'compare_last_month',
      month: '2026-12',
      categoryId: 'mercado',
      label: null,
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
    const option = (label: string) => ({
      label,
      question: { intent: 'spent_category' as const, month: '2026-12', categoryHint: label },
    })
    expect(
      render({
        kind: 'clarify',
        hint: 'merc',
        options: [option('Mercado'), option('Lazer'), option('Casa')],
      }),
    ).toBe('"merc" pode ser Mercado, Lazer ou Casa. Qual delas?')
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
      'Dezembro, onde mais foi dinheiro:\n1. Mercado: R$ 185,00 (59%)\n2. Casa: R$ 90,00 (28%)\n3. Delivery: R$ 40,00 (13%)\nO painel do mês mostra o resto.',
    )
  })

  it('mês sem gasto: diz que não tem, com o número', () => {
    const text = render(ask({ intent: 'top_categories', month: '2026-10', categoryHint: null }))
    expect(text).toBe(
      'Em outubro, nenhum gasto com categoria ainda: R$ 0,00. Quando lançar, eu conto onde foi.',
    )
  })
})

describe('assunto além da categoria e perguntas novas (ADR 0023)', () => {
  const namorada = {
    id: 'namorada',
    name: 'Namorada',
    kind: 'expense' as const,
    parentId: 'lazer',
    archivedAt: null,
  }
  const pix = (cents: number, occurredOn: string, description: string): DashboardRow => ({
    ...row(-cents, 'namorada', occurredOn),
    description,
    bankDescription: null,
  })
  const rich: AnswerData = {
    ...data,
    categories: [...categories, namorada],
    transactions: [
      ...data.transactions,
      pix(800, '2026-12-09', 'Pix enviado Bia Souza Lima'),
      pix(2500, '2026-12-03', 'Pix enviado Bia Souza Lima'),
      { ...row(-6000, 'delivery', '2026-12-07'), description: 'iFood', tagIds: ['viagem'] },
      { ...row(-2000, 'mercado', '2026-12-06'), accountId: 'nubank', description: 'Feira' },
    ],
    tags: [{ id: 'viagem', name: 'Viagem' }],
    accounts: [
      { id: 'inter', name: 'Inter' },
      { id: 'nubank', name: 'Nubank' },
    ],
  }
  const askRich = (q: Question) => answerQuestion(q, rich)
  const nameOf = (id: string) => (id === 'namorada' ? 'Lazer › Namorada' : (names.get(id) ?? '?'))
  const say = (a: Answer) => renderAnswer(a, { today: rich.today, money, categoryName: nameOf })

  it('acha pela descrição: total, quantos e onde caiu a maior parte', () => {
    const answer = askRich({
      intent: 'spent_category',
      month: '2026-12',
      categoryHint: 'bia souza',
    })
    expect(answer).toEqual({
      kind: 'spent_subject',
      month: '2026-12',
      label: 'bia souza',
      spentCents: 3300,
      count: 2,
      topCategoryId: 'namorada',
    })
    expect(say(answer)).toBe(
      'Em dezembro, foram R$ 33,00 com bia souza (2 lançamentos). A maior parte em Lazer › Namorada.',
    )
  })

  it('acha subcategoria pelo jeito de falar ("a minha namorada")', () => {
    expect(
      askRich({ intent: 'spent_category', month: '2026-12', categoryHint: 'a minha namorada' }),
    ).toMatchObject({ kind: 'spent_category', categoryId: 'namorada', spentCents: 3300 })
  })

  it('acha tag e conta pelo nome', () => {
    expect(
      askRich({ intent: 'spent_category', month: '2026-12', categoryHint: 'viagem' }),
    ).toMatchObject({ kind: 'spent_subject', label: 'Viagem', spentCents: 6000, count: 1 })
    expect(
      askRich({ intent: 'spent_category', month: '2026-12', categoryHint: 'nubank' }),
    ).toMatchObject({ kind: 'spent_subject', label: 'Nubank', spentCents: 2000 })
  })

  it('lista os gastos do assunto, do mais recente', () => {
    const answer = askRich({
      intent: 'list_transactions',
      month: '2026-12',
      categoryHint: 'bia souza',
    })
    expect(say(answer)).toBe(
      'Gastos com bia souza em dezembro, do mais recente:\n09/12 · Pix enviado Bia Souza Lima · R$ 8,00\n03/12 · Pix enviado Bia Souza Lima · R$ 25,00\nTotal: R$ 33,00.',
    )
  })

  it('os maiores gastos do mês', () => {
    const answer = askRich({ intent: 'biggest_expenses', month: '2026-12', categoryHint: null })
    expect(answer.kind === 'transactions' && answer.items.map((i) => i.spentCents)).toEqual([
      12000, 9000, 8000,
    ])
    expect(answer).toMatchObject({ mode: 'biggest', count: 8 })
  })

  it('previsão: só com o painel calculado e no mês atual', () => {
    const forecast = {
      forecastCents: 150000,
      cashBalanceCents: 200000,
      cardDueCents: 30000,
      scheduledCents: 0,
      expectedSpendingCents: 40000,
      expectedIncomeCents: 20000,
      historyMonths: 3,
    }
    const q: Question = { intent: 'forecast', month: '2026-12', categoryHint: null }
    expect(askRich(q)).toEqual({ kind: 'needs_app' })
    expect(say(answerQuestion(q, { ...rich, forecast }))).toBe(
      'Pela previsão, você fecha dezembro com R$ 1500,00 nas contas (fora o cartão). Pela média, ainda devem sair uns R$ 400,00 de gastos e R$ 300,00 de fatura, e entrar R$ 200,00.',
    )
    expect(answerQuestion({ ...q, month: '2026-11' }, { ...rich, forecast })).toEqual({
      kind: 'forecast_not_current',
      month: '2026-11',
    })
  })

  it('quanto ainda posso gastar: pelos tetos, por dia até o fim do mês', () => {
    const all = askRich({ intent: 'safe_to_spend', month: '2026-12', categoryHint: null })
    // Mercado: 200 - 205 = passou (conta 0); Delivery: 100 - 100 = 0.
    expect(all).toMatchObject({ basis: 'budget', leftCents: 0, daysLeft: 22 })
    const delivery = answerQuestion(
      { intent: 'safe_to_spend', month: '2026-12', categoryHint: 'delivery' },
      data,
    )
    expect(delivery).toMatchObject({ basis: 'budget', leftCents: 6000, categoryId: 'delivery' })
    expect(say(delivery)).toBe(
      'Em Delivery, ainda cabem R$ 60,00 no teto: uns R$ 2,72 por dia nos próximos 22 dias.',
    )
  })

  it('sem tetos, vai pela previsão; sem previsão, manda para o app', () => {
    const q: Question = { intent: 'safe_to_spend', month: '2026-12', categoryHint: null }
    expect(answerQuestion(q, { ...rich, budgets: [] })).toEqual({ kind: 'needs_app' })
    expect(
      answerQuestion(q, {
        ...rich,
        budgets: [],
        forecast: {
          forecastCents: 44000,
          cashBalanceCents: 0,
          cardDueCents: 0,
          scheduledCents: 0,
          expectedSpendingCents: 0,
          expectedIncomeCents: 0,
          historyMonths: 1,
        },
      }),
    ).toMatchObject({ basis: 'forecast', leftCents: 44000 })
  })

  it('compara assunto de texto com o mês anterior', () => {
    expect(
      askRich({ intent: 'compare_last_month', month: '2026-12', categoryHint: 'bia souza' }),
    ).toMatchObject({ label: 'bia souza', currentCents: 3300, previousCents: 0 })
  })

  it('não achou nada: diz o que procurou e sugere onde mais foi dinheiro', () => {
    const answer = askRich({
      intent: 'spent_category',
      month: '2026-12',
      categoryHint: 'academia',
    })
    expect(say(answer)).toBe(
      'Não achei "academia" nos lançamentos do mês. Onde mais foi dinheiro: Mercado, Delivery ou Casa. É algum deles?',
    )
  })

  it('categoria e tag com o mesmo nome: o botão diz qual é qual', () => {
    const answer = answerQuestion(
      { intent: 'spent_category', month: '2026-12', categoryHint: 'viagem' },
      {
        ...rich,
        categories: [...rich.categories, { ...namorada, id: 'v', name: 'Viagem', parentId: null }],
      },
    )
    expect(answer.kind === 'clarify' && answer.options.map((o) => o.label)).toEqual([
      'Viagem',
      'Viagem (tag)',
    ])
  })

  it('quanto posso gastar com uma tag: teto só existe por categoria', () => {
    const answer = askRich({ intent: 'safe_to_spend', month: '2026-12', categoryHint: 'viagem' })
    expect(answer).toEqual({ kind: 'no_budget_for_subject', label: 'Viagem' })
    expect(say(answer)).toBe(
      'Teto só existe por categoria, e Viagem não é uma. Pergunte quanto gastou com Viagem que eu respondo.',
    )
  })
})

describe('mesmo ponto do mês anterior (ADR 0023)', () => {
  it('compara até o mesmo dia e diz acima ou abaixo', () => {
    const withNovember: AnswerData = {
      ...data,
      transactions: [...data.transactions, row(-20000, 'mercado', '2026-11-04')],
    }
    const total = answerQuestion(
      { intent: 'spent_total', month: '2026-12', categoryHint: null },
      withNovember,
    )
    expect(total).toMatchObject({ spentCents: 31500, previousToDateCents: 20000 })
    expect(render(total)).toBe(
      'Em dezembro, você gastou R$ 315,00 até agora, 58% acima de novembro no mesmo ponto. O painel do mês mostra por categoria.',
    )
  })

  it('mês que já passou não compara', () => {
    expect(ask({ intent: 'spent_total', month: '2026-11', categoryHint: null })).toEqual({
      kind: 'spent_total',
      month: '2026-11',
      spentCents: 18000,
    })
  })
})
