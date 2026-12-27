import { describe, expect, it } from 'vitest'

import type { DashboardRow } from '../dashboard/flows.ts'
import { freeMoney } from '../daily/freeMoney.ts'
import { answerQuestion, questionRange, type AnswerData } from './answer.ts'
import { renderAnswer } from './answerTexts.ts'
import { followUpsFor } from './proactive.ts'
import { parseFollowUp, parseQuestionDetailed, type Question } from './question.ts'

// Quinta-feira.
const today = '2026-12-24'

const ask = (text: string): Question => {
  const parsed = parseQuestionDetailed(text, today)
  if (parsed === null) throw new Error(`não entendeu: ${text}`)
  expect(parsed.leftover).toEqual([])
  return parsed.question
}

describe('período citado na pergunta', () => {
  it.each([
    ['quanto gastei hoje?', '2026-12-24', '2026-12-25', 'Hoje'],
    ['quanto gastei ontem?', '2026-12-23', '2026-12-24', 'Ontem'],
    ['quanto gastei essa semana?', '2026-12-21', '2026-12-25', 'Nesta semana'],
    ['quanto gastei na semana passada?', '2026-12-14', '2026-12-21', 'Na semana passada'],
    ['quanto gastei no fim de semana?', '2026-12-19', '2026-12-21', 'No fim de semana'],
    ['quanto gastei esse ano?', '2026-01-01', '2026-12-25', 'Neste ano'],
    ['quanto gastei em 2025?', '2025-01-01', '2026-01-01', 'Em 2025'],
    ['quanto gastei no ano passado?', '2025-01-01', '2026-01-01', 'Em 2025'],
    ['quanto gastei nos últimos 7 dias?', '2026-12-18', '2026-12-25', 'Nos últimos 7 dias'],
    ['quanto gastei nos últimos 3 meses?', '2026-10-01', '2026-12-25', 'Nos últimos 3 meses'],
    ['quanto gastei na sexta?', '2026-12-18', '2026-12-19', 'Na sexta'],
    ['quanto gastei dia 5?', '2026-12-05', '2026-12-06', 'No dia 5'],
  ])('"%s"', (text, from, until, label) => {
    const question = ask(text)
    expect(question).toMatchObject({ intent: 'spent_total', span: { from, until, label } })
    expect(questionRange(question)).toEqual({ first: from, nextFirst: until })
  })

  it('junta o assunto e o período', () => {
    expect(ask('quanto gastei com mercado semana passada?')).toMatchObject({
      intent: 'spent_category',
      categoryHint: 'mercado',
      span: { label: 'Na semana passada' },
    })
  })

  it('"até hoje" e um mês com ano continuam sendo o mês', () => {
    expect(ask('quanto gastei até hoje?').span).toBeUndefined()
    expect(ask('quanto gastei em março de 2025?')).toMatchObject({ month: '2025-03' })
    expect(ask('quanto gastei em março de 2025?').span).toBeUndefined()
  })

  it('"quanto posso gastar hoje?" olha para a frente', () => {
    expect(ask('quanto posso gastar hoje?')).toMatchObject({ intent: 'safe_to_spend' })
    expect(ask('quanto posso gastar hoje?').span).toBeUndefined()
  })

  it('continua a conversa: "e ontem?" e depois "e com uber?"', () => {
    const first = ask('quanto gastei com mercado hoje?')
    const second = parseFollowUp('e ontem?', first, today)
    expect(second).toMatchObject({ categoryHint: 'mercado', span: { label: 'Ontem' } })
    const third = second === null ? null : parseFollowUp('e com uber?', second, today)
    expect(third).toMatchObject({ categoryHint: 'uber', span: { label: 'Ontem' } })
    const month = second === null ? null : parseFollowUp('e no mês passado?', second, today)
    expect(month?.span).toBeUndefined()
  })
})

const row = (id: string, occurredOn: string, amountCents: number, more = {}): DashboardRow => ({
  id,
  occurredOn,
  amountCents,
  accountId: 'inter',
  categoryId: 'mercado',
  transferId: null,
  description: 'Feira',
  ...more,
})

const data = (more: Partial<AnswerData> = {}): AnswerData => ({
  today,
  categories: [
    { id: 'mercado', name: 'Mercado', kind: 'expense', parentId: null, archivedAt: null },
    { id: 'feira', name: 'Feira', kind: 'expense', parentId: 'mercado', archivedAt: null },
    { id: 'cursos', name: 'Cursos', kind: 'expense', parentId: null, archivedAt: '2026-11-01' },
  ],
  transactions: [
    row('a', '2026-12-24', -1000),
    row('b', '2026-12-23', -2000),
    row('c', '2026-12-02', -4000, { categoryId: 'cursos' }),
  ],
  budgets: [],
  reimbursements: [],
  ...more,
})

const text = (question: Question, d: AnswerData = data()) =>
  renderAnswer(answerQuestion(question, d), {
    today,
    money: (c) => `R$ ${String(c / 100)}`,
    categoryName: (id) => id,
  })

describe('respostas do período', () => {
  it('soma só o período e diz qual foi', () => {
    expect(text(ask('quanto gastei hoje?'))).toBe('Hoje, você gastou R$ 10.')
    expect(text(ask('quanto gastei com mercado ontem?'))).toBe('Ontem, foram R$ 20 com mercado.')
    expect(text(ask('quais foram os gastos de ontem?'))).toContain('Gastos ontem')
    expect(text(ask('quanto gastei em 2025?'))).toBe('Em 2025, nenhum gasto lançado: R$ 0.')
  })

  it('não oferece comparar um dia com o mês anterior', () => {
    const question = ask('quanto gastei com mercado ontem?')
    const answer = answerQuestion(question, data())
    const labels = followUpsFor(question, answer, { today, categoryName: (id) => id })
    expect(labels.map((o) => o.label)).toEqual(['Ver os lançamentos', 'Como está o teto?'])
  })

  it('categoria arquivada responde pelo nome', () => {
    expect(text(ask('quanto gastei com cursos?'))).toContain('R$ 40 com cursos')
  })
})

describe('quanto ainda posso gastar', () => {
  it('o teto da subcategoria não soma com o da mãe', () => {
    const budgets = [
      { categoryId: 'mercado', month: '2026-12', plannedCents: 40000 },
      { categoryId: 'feira', month: '2026-12', plannedCents: 10000 },
    ]
    expect(
      answerQuestion(ask('quanto posso gastar?'), data({ budgets, transactions: [] })),
    ).toMatchObject({ kind: 'safe_to_spend', leftCents: 40000 })
  })

  const items = [
    {
      key: 'luz',
      source: 'series' as const,
      on: '2026-12-28',
      label: 'Luz',
      amountCents: -10000,
      estimated: true,
    },
    {
      key: 'salario',
      source: 'series' as const,
      on: '2027-01-05',
      label: 'Salário',
      amountCents: 200000,
      estimated: true,
    },
  ]
  const free = freeMoney({ today, cashCents: 70000, guardedCents: 0, items })

  it('no app, é o mesmo "livre por dia" do Início', () => {
    expect(text(ask('quanto posso gastar por dia?'), data({ free }))).toBe(
      'Dá para gastar R$ 50 por dia até 04/01, véspera da próxima entrada (Salário). São R$ 600 livres, já descontadas as contas que vêm aí.',
    )
  })

  it('com fatura logo depois da entrada, dá os dois valores (ADR 0055)', () => {
    const card = {
      key: 'c:2027-01',
      source: 'statement' as const,
      on: '2027-01-06',
      label: 'Cartão Norte',
      amountCents: -30000,
      estimated: true,
    }
    const two = freeMoney({ today, cashCents: 70000, guardedCents: 0, items: [...items, card] })
    expect(text(ask('quanto posso gastar por dia?'), data({ free: two }))).toBe(
      'Guardando a fatura de R$ 300, que vence em 06/01, dá para gastar R$ 25 por dia até 04/01, véspera da próxima entrada (Salário).\nDeixando a fatura para a próxima entrada, R$ 50 por dia.',
    )
  })

  it('"o que vem aí?" lista o que sai e o que entra', () => {
    expect(text(ask('o que vem aí?'), data({ free }))).toBe(
      'Nos próximos 30 dias saem R$ 100 e entram R$ 2000:\n28/12 · Luz · R$ 100\n05/01 · Salário · +R$ 2000',
    )
    expect(text(ask('o que vem aí?'))).toBe('Essa eu mostro no app, no painel do mês.')
  })
})
