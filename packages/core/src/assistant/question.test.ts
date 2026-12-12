import { describe, expect, it } from 'vitest'

import { classifyText } from './classifyText.ts'
import { aiQuestionSchema, parseFollowUp, parseQuestion, questionFromAi } from './question.ts'

const today = '2026-12-10'

describe('classifyText', () => {
  it('pergunta: termina com "?" ou começa com palavra de pergunta', () => {
    expect(classifyText('quanto gastei com mercado esse mês')).toBe('question')
    expect(classifyText('Qual meu saldo')).toBe('question')
    expect(classifyText('saldo')).toBe('question')
    expect(classifyText('gastei muito com ifood?')).toBe('question')
  })

  it('lançamento: o resto, inclusive "recebi" e "gastei" com valor', () => {
    expect(classifyText('almoço 32 inter')).toBe('entry')
    expect(classifyText('recebi 800 freela nubank')).toBe('entry')
    expect(classifyText('gastei 30 no uber')).toBe('entry')
    expect(classifyText('  ')).toBe('entry')
  })
})

describe('parseQuestion', () => {
  it('gasto numa categoria no mês atual', () => {
    expect(parseQuestion('quanto gastei com mercado esse mês?', today)).toEqual({
      intent: 'spent_category',
      month: '2026-12',
      categoryHint: 'mercado',
    })
    expect(parseQuestion('Quanto eu gastei no delivery?', today)).toMatchObject({
      intent: 'spent_category',
      categoryHint: 'delivery',
    })
    expect(parseQuestion('quanto gastei com o ifood', today)).toMatchObject({
      categoryHint: 'ifood',
    })
  })

  it('período: mês passado, mês pelo nome e mês com ano', () => {
    expect(parseQuestion('quanto gastei no mês passado', today)).toEqual({
      intent: 'spent_total',
      month: '2026-11',
      categoryHint: null,
    })
    expect(parseQuestion('quanto gastei com mercado em março', today)).toMatchObject({
      month: '2026-03',
      categoryHint: 'mercado',
    })
    expect(parseQuestion('quanto gastei em março de 2025', today)).toMatchObject({
      intent: 'spent_total',
      month: '2025-03',
    })
  })

  it('mês pelo nome que ainda não chegou é o do ano passado', () => {
    expect(parseQuestion('quanto gastei em dezembro', '2026-11-20')?.month).toBe('2025-12')
  })

  it('receita, saldo, orçamento e comparação', () => {
    expect(parseQuestion('quanto recebi esse mês', today)).toMatchObject({ intent: 'income_total' })
    expect(parseQuestion('qual meu saldo?', today)).toMatchObject({ intent: 'balance' })
    expect(parseQuestion('como está o orçamento do mercado?', today)).toMatchObject({
      intent: 'budget_status',
      categoryHint: 'mercado',
    })
    expect(parseQuestion('como estão os tetos', today)).toMatchObject({
      intent: 'budget_status',
      categoryHint: null,
    })
    expect(parseQuestion('quanto gastei com mercado comparado ao mês passado?', today)).toEqual({
      intent: 'compare_last_month',
      month: '2026-12',
      categoryHint: 'mercado',
    })
  })

  it('não entende o que não é pergunta de dinheiro', () => {
    expect(parseQuestion('qual a capital da França?', today)).toBeNull()
    expect(parseQuestion('', today)).toBeNull()
  })
})

describe('questionFromAi', () => {
  it('traduz o período e recusa "unknown" e mês faltando', () => {
    expect(
      questionFromAi(
        { intent: 'spent_total', period: 'last_month', month: null, categoryHint: null },
        today,
      ),
    ).toEqual({ intent: 'spent_total', month: '2026-11', categoryHint: null })
    expect(
      questionFromAi(
        { intent: 'spent_category', period: 'month', month: '2026-03', categoryHint: 'mercado' },
        today,
      ),
    ).toEqual({ intent: 'spent_category', month: '2026-03', categoryHint: 'mercado' })
    expect(
      questionFromAi(
        { intent: 'unknown', period: 'this_month', month: null, categoryHint: null },
        today,
      ),
    ).toBeNull()
    expect(
      questionFromAi(
        { intent: 'spent_total', period: 'month', month: null, categoryHint: null },
        today,
      ),
    ).toBeNull()
  })

  it('o Zod barra campo a mais, mês inválido e intenção inventada', () => {
    const base = { intent: 'spent_total', period: 'this_month', month: null, categoryHint: null }
    expect(aiQuestionSchema.safeParse(base).success).toBe(true)
    expect(aiQuestionSchema.safeParse({ ...base, extra: 1 }).success).toBe(false)
    expect(aiQuestionSchema.safeParse({ ...base, month: '2026-13' }).success).toBe(false)
    expect(aiQuestionSchema.safeParse({ ...base, intent: 'delete_all' }).success).toBe(false)
  })
})

describe('onde mais gastei (ADR 0021)', () => {
  it('vira top_categories, no mês citado', () => {
    expect(parseQuestion('onde mais gastei esse mês?', today)).toEqual({
      intent: 'top_categories',
      month: '2026-12',
      categoryHint: null,
    })
    expect(parseQuestion('quais foram meus maiores gastos no mês passado?', today)).toMatchObject({
      intent: 'top_categories',
      month: '2026-11',
    })
    expect(parseQuestion('em que eu gastei mais em outubro', today)).toMatchObject({
      intent: 'top_categories',
      month: '2026-10',
    })
  })

  it('com categoria citada, continua sendo gasto na categoria', () => {
    expect(parseQuestion('quanto gastei com mercado', today)?.intent).toBe('spent_category')
  })
})

describe('parseFollowUp (ADR 0021)', () => {
  const previous = { intent: 'spent_category', month: '2026-12', categoryHint: 'mercado' } as const

  it('troca o mês e mantém o resto', () => {
    expect(parseFollowUp('e no mês passado?', previous, today)).toEqual({
      intent: 'spent_category',
      month: '2026-11',
      categoryHint: 'mercado',
    })
    expect(parseFollowUp('E em março?', previous, today)).toMatchObject({ month: '2026-03' })
  })

  it('troca a categoria e mantém o mês', () => {
    const november = { ...previous, month: '2026-11' } as const
    expect(parseFollowUp('e com delivery?', november, today)).toEqual({
      intent: 'spent_category',
      month: '2026-11',
      categoryHint: 'delivery',
    })
    expect(parseFollowUp('e o lazer?', previous, today)).toMatchObject({ categoryHint: 'lazer' })
  })

  it('do total para uma categoria e de volta', () => {
    const total = { intent: 'spent_total', month: '2026-12', categoryHint: null } as const
    expect(parseFollowUp('e com mercado?', total, today)).toMatchObject({
      intent: 'spent_category',
      categoryHint: 'mercado',
    })
    expect(parseFollowUp('e no total?', previous, today)).toEqual({
      intent: 'spent_total',
      month: '2026-12',
      categoryHint: null,
    })
  })

  it('troca de assunto: orçamento, saldo e receita', () => {
    expect(parseFollowUp('e o orçamento?', previous, today)).toMatchObject({
      intent: 'budget_status',
      categoryHint: 'mercado',
    })
    expect(parseFollowUp('e o saldo?', previous, today)).toMatchObject({
      intent: 'balance',
      categoryHint: null,
    })
    expect(parseFollowUp('e a receita do mês passado?', previous, today)).toEqual({
      intent: 'income_total',
      month: '2026-11',
      categoryHint: null,
    })
  })

  it('onde mais gastei, depois outro mês ou uma categoria', () => {
    const top = { intent: 'top_categories', month: '2026-12', categoryHint: null } as const
    expect(parseFollowUp('e no mês passado?', top, today)).toMatchObject({
      intent: 'top_categories',
      month: '2026-11',
    })
    expect(parseFollowUp('e com mercado?', top, today)).toMatchObject({
      intent: 'spent_category',
      categoryHint: 'mercado',
    })
  })

  it('não é continuação: segue o caminho normal', () => {
    expect(parseFollowUp('quanto gastei com mercado', previous, today)).toBeNull()
    expect(parseFollowUp('e', previous, today)).toBeNull()
    expect(parseFollowUp('e aí?', previous, today)).toBeNull()
    expect(parseFollowUp('e em fevereiro de 2099?', previous, today)).toMatchObject({
      month: '2099-02',
    })
    const balance = { intent: 'balance', month: '2026-12', categoryHint: null } as const
    expect(parseFollowUp('e com mercado?', balance, today)).toBeNull()
  })
})
