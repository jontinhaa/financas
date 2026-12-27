import { describe, expect, it } from 'vitest'

import type { BudgetProgress } from '../dashboard/budget.ts'
import type { PacePoint } from '../dashboard/pace.ts'
import type { Answer } from './answer.ts'
import { followUpsFor, openingMessage, pickOpening, type OpeningInput } from './proactive.ts'
import type { Question } from './question.ts'

const today = '2026-12-10'
const money = (cents: number) =>
  `R$ ${String(Math.trunc(cents / 100))},${String(Math.abs(cents) % 100).padStart(2, '0')}`
const names: Record<string, string> = { mercado: 'Mercado', delivery: 'Delivery' }
const ctx = { today, money, categoryName: (id: string) => names[id] ?? '?' }

describe('followUpsFor', () => {
  const mercado: Question = { intent: 'spent_category', month: '2026-12', categoryHint: 'mercado' }

  it('depois de uma categoria: lançamentos, comparar e teto, com o mesmo assunto', () => {
    const answer: Answer = {
      kind: 'spent_category',
      month: '2026-12',
      categoryId: 'mercado',
      spentCents: 100,
    }
    expect(followUpsFor(mercado, answer, ctx)).toEqual([
      { label: 'Ver os lançamentos', question: { ...mercado, intent: 'list_transactions' } },
      { label: 'Comparar com novembro', question: { ...mercado, intent: 'compare_last_month' } },
      { label: 'Como está o teto?', question: { ...mercado, intent: 'budget_status' } },
    ])
  })

  it('depois do total do mês atual, oferece a previsão; de mês passado, não', () => {
    const total: Question = { intent: 'spent_total', month: '2026-12', categoryHint: null }
    const answer: Answer = { kind: 'spent_total', month: '2026-12', spentCents: 100 }
    expect(followUpsFor(total, answer, ctx).map((o) => o.label)).toEqual([
      'Onde mais gastei?',
      'Maiores gastos',
      'Previsão do mês',
    ])
    expect(
      followUpsFor({ ...total, month: '2026-10' }, { ...answer, month: '2026-10' }, ctx).map(
        (o) => o.label,
      ),
    ).toEqual(['Onde mais gastei?', 'Maiores gastos'])
  })

  it('"onde mais gastei" abre a primeira categoria com o assunto já resolvido', () => {
    const top: Question = { intent: 'top_categories', month: '2026-12', categoryHint: null }
    const [first] = followUpsFor(
      top,
      {
        kind: 'top_categories',
        month: '2026-12',
        items: [{ categoryId: 'mercado', spentCents: 100 }],
        spentCents: 100,
      },
      ctx,
    )
    expect(first).toEqual({
      label: 'Ver Mercado',
      question: {
        intent: 'list_transactions',
        month: '2026-12',
        categoryHint: 'Mercado',
        subject: { kind: 'category', id: 'mercado' },
      },
    })
  })

  it('pergunta de volta não ganha próxima pergunta', () => {
    expect(followUpsFor(mercado, { kind: 'clarify', hint: 'x', options: [] }, ctx)).toEqual([])
  })
})

const budget = (categoryId: string, percent: number, leftCents: number): BudgetProgress => ({
  categoryId,
  plannedCents: 10000,
  spentCents: 10000 - leftCents,
  leftCents,
  percent,
  level: percent > 100 ? 'over' : percent >= 80 ? 'warning' : 'ok',
})

const paceAt = (currentCents: number, averageCents: number | null): PacePoint[] =>
  Array.from({ length: 31 }, (_, i) => ({
    day: i + 1,
    currentCents: i < 10 ? currentCents : null,
    averageCents,
    knownCents: currentCents,
    rhythmCents: averageCents,
    openCents: 0,
  }))

const base: OpeningInput = {
  today,
  spentCents: 50000,
  budgets: [],
  pace: paceAt(50000, 50000),
  forecast: null,
  categories: [
    { categoryId: null, currentCents: 90000 },
    { categoryId: 'mercado', currentCents: 30000 },
  ],
}

describe('pickOpening e openingMessage', () => {
  it('teto apertado vem primeiro, com os dias que faltam', () => {
    const opening = pickOpening({ ...base, budgets: [budget('delivery', 85, 1500)] })
    expect(opening).toMatchObject({ kind: 'budget', daysLeft: 22 })
    const message = opening && openingMessage(opening, ctx)
    expect(message?.text).toBe(
      'Oi! Faltam 22 dias e Delivery já está em 85% do teto: sobram R$ 15,00.',
    )
    expect(message?.actions.map((a) => a.label)).toEqual(['Ver Delivery', 'Como estão os tetos?'])
  })

  it('ritmo acima do normal, depois previsão negativa', () => {
    const fast = { ...base, pace: paceAt(66000, 50000) }
    expect(pickOpening(fast)).toEqual({
      kind: 'pace',
      currentCents: 66000,
      averageCents: 50000,
      percent: 32,
    })
    const forecast = {
      forecastCents: -2000,
      cashBalanceCents: 0,
      cardDueCents: 0,
      scheduledCents: 0,
      expectedSpendingCents: 0,
      expectedIncomeCents: 0,
      historyMonths: 1,
    }
    expect(pickOpening({ ...base, forecast })).toEqual({ kind: 'forecast', forecastCents: -2000 })
  })

  it('diferença pequena não vira destaque: fica onde mais foi dinheiro', () => {
    const opening = pickOpening({ ...base, pace: paceAt(52000, 50000) })
    expect(opening).toEqual({
      kind: 'top',
      categoryId: 'mercado',
      categoryCents: 30000,
      spentCents: 50000,
    })
    expect(opening && openingMessage(opening, ctx).text).toBe(
      'Oi! Em dezembro, até agora, foram R$ 500,00 de gastos. A maior parte em Mercado: R$ 300,00.',
    )
  })

  it('ritmo abaixo do normal elogia, sem bronca', () => {
    const opening = pickOpening({ ...base, pace: paceAt(30000, 50000) })
    expect(opening && openingMessage(opening, ctx).text).toBe(
      'Oi! Até hoje foram R$ 300,00, 40% abaixo do normal para este ponto do mês. Mandou bem.',
    )
  })

  it('sem gasto ainda, nem o ritmo abaixo do normal vira destaque', () => {
    expect(pickOpening({ ...base, spentCents: 0, pace: paceAt(0, 30000) })).toBeNull()
  })

  it('mês sem gasto não tem destaque', () => {
    expect(
      pickOpening({ ...base, spentCents: 0, pace: paceAt(0, null), categories: [] }),
    ).toBeNull()
  })
})
