import { describe, expect, it } from 'vitest'

import { classifyText, looksLikeQuestion } from './classifyText.ts'
import {
  aiQuestionSchema,
  parseFollowUp,
  parseQuestion,
  parseQuestionDetailed,
  questionFromAi,
  replyToClarify,
} from './question.ts'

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

describe('perguntas novas e sobra (ADR 0023)', () => {
  it('as frases do teste real', () => {
    expect(parseQuestionDetailed('Qual a previsão de gastos para esse mes?', today)).toEqual({
      question: { intent: 'forecast', month: '2026-12', categoryHint: null },
      leftover: [],
    })
    expect(parseQuestionDetailed('Quanto eu gastei com a bia souza?', today)).toEqual({
      question: { intent: 'spent_category', month: '2026-12', categoryHint: 'bia souza' },
      leftover: [],
    })
  })

  it('previsão, quanto posso gastar, lista e maior gasto', () => {
    expect(parseQuestion('quanto vai sobrar no fim do mês?', today)).toMatchObject({
      intent: 'forecast',
    })
    expect(parseQuestion('quanto ainda posso gastar com delivery?', today)).toEqual({
      intent: 'safe_to_spend',
      month: '2026-12',
      categoryHint: 'delivery',
    })
    expect(parseQuestion('o que gastei com a bia em novembro?', today)).toEqual({
      intent: 'list_transactions',
      month: '2026-11',
      categoryHint: 'bia',
    })
    expect(parseQuestion('mostra os lançamentos de delivery', today)).toMatchObject({
      intent: 'list_transactions',
      categoryHint: 'delivery',
    })
    expect(parseQuestion('qual foi meu maior gasto esse mês?', today)).toMatchObject({
      intent: 'biggest_expenses',
      categoryHint: null,
    })
    expect(parseQuestion('compra mais cara de mercado', today)).toMatchObject({
      intent: 'biggest_expenses',
      categoryHint: 'mercado',
    })
    // O plural continua sendo "onde mais gastei".
    expect(parseQuestion('quais foram meus maiores gastos?', today)).toMatchObject({
      intent: 'top_categories',
    })
  })

  it('palavra que o parser não conhece fica na sobra', () => {
    expect(parseQuestionDetailed('quanto gastei de média por semana?', today)).toMatchObject({
      leftover: ['semana'],
    })
    expect(parseQuestionDetailed('quanto gastei com mercado esse mês?', today)?.leftover).toEqual(
      [],
    )
  })
})

describe('classifyText sem valor (ADR 0023)', () => {
  it('frase sem número é conversa, não lançamento', () => {
    expect(classifyText('A minha namorada')).toBe('question')
    expect(classifyText('mercado')).toBe('question')
    expect(classifyText('almoço trinta reais')).toBe('entry')
    expect(classifyText('uber 18')).toBe('entry')
  })
})

describe('replyToClarify (ADR 0023)', () => {
  const pending = {
    intent: 'spent_category' as const,
    month: '2026-12',
    categoryHint: 'bia',
    subject: { kind: 'text' as const, text: 'bia' },
  }

  it('resposta curta vira a mesma pergunta com o assunto novo', () => {
    expect(replyToClarify('A minha namorada', pending, today)).toEqual({
      intent: 'spent_category',
      month: '2026-12',
      categoryHint: 'A minha namorada',
    })
  })

  it('lançamento, pergunta nova ou frase longa seguem o caminho normal', () => {
    expect(replyToClarify('almoço 32 inter', pending, today)).toBeNull()
    expect(replyToClarify('quanto gastei com mercado?', pending, today)).toBeNull()
    expect(replyToClarify('saldo', pending, today)).toBeNull()
    expect(
      replyToClarify('olha eu queria saber uma coisa diferente agora', pending, today),
    ).toBeNull()
  })
})

describe('ajustes do pente-fino (ADR 0023)', () => {
  it('categoria com nome comum ("compras") é o assunto, não o fim dele', () => {
    expect(parseQuestion('quanto gastei com compras?', today)).toEqual({
      intent: 'spent_category',
      month: '2026-12',
      categoryHint: 'compras',
    })
  })

  it('continuação do mesmo assunto mantém o que o botão já resolveu', () => {
    const picked = {
      intent: 'spent_category' as const,
      month: '2026-12',
      categoryHint: 'Lazer › Namorada',
      subject: { kind: 'category' as const, id: 'namorada' },
    }
    expect(parseFollowUp('e no mês passado?', picked, today)).toEqual({
      ...picked,
      month: '2026-11',
    })
    expect(parseFollowUp('e com mercado?', picked, today)).toEqual({
      intent: 'spent_category',
      month: '2026-12',
      categoryHint: 'mercado',
    })
  })

  it('continuação funciona nas intenções novas', () => {
    const list = { intent: 'list_transactions' as const, month: '2026-12', categoryHint: 'mercado' }
    expect(parseFollowUp('e com uber?', list, today)).toMatchObject({
      intent: 'list_transactions',
      categoryHint: 'uber',
    })
  })

  it('cara de pergunta: "?" ou palavra de pergunta, não só a falta de valor', () => {
    expect(looksLikeQuestion('almoço inter')).toBe(false)
    expect(looksLikeQuestion('quanto gastei')).toBe(true)
    expect(looksLikeQuestion('mercado?')).toBe(true)
  })
})
