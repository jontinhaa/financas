import { describe, expect, it } from 'vitest'

import { aiPlanSchema, planDraftFromAi, AI_PLAN_TASK, type AiPlan } from './ai.ts'
import { draftQuestions, moneyFromText, monthFromText, parsePlanPhrase } from './phrase.ts'

const TODAY = '2026-12-15'
const read = (text: string) => {
  const d = parsePlanPhrase(text, TODAY)
  return d === null ? null : [d.title, d.kind, d.priceCents, d.targetMonth]
}

describe('parsePlanPhrase', () => {
  it.each([
    ['quero um carro', ['Carro', 'car', null, null]],
    ['Quero um carro de 40 mil', ['Carro', 'car', 4000000, null]],
    ['viagem pro Chile em julho', ['Viagem pro Chile', 'trip', null, '2027-07']],
    ['quero viajar pro Chile em julho de 2028', ['Viagem pro Chile', 'trip', null, '2028-07']],
    ['quero conhecer o Japão ano que vem', ['Viagem: Japão', 'trip', null, '2027-12']],
    ['quero fazer uma viagem de 8 mil em 6 meses', ['Viagem', 'trip', 800000, '2027-06']],
    ['trocar de celular', ['Celular', 'electronics', null, null]],
    ['quero trocar meu celular pelo iphone 15', ['Iphone 15', 'electronics', null, null]],
    ['vou comprar um notebook até março', ['Notebook', 'electronics', null, '2027-03']],
    ['juntar 15 mil pra uma moto', ['Moto', 'motorcycle', 1500000, null]],
    ['to juntando pra uma moto', ['Moto', 'motorcycle', null, null]],
    ['quero uma mesa pro computador', ['Mesa pro computador', 'home_item', null, null]],
    ['quero fazer pós-graduação', ['Pós-graduação', 'course', null, null]],
    ['quero um ps5', ['Ps5', 'electronics', null, null]],
  ])('%s', (text, expected) => {
    expect(read(text)).toEqual(expected)
  })

  it.each([
    ['quero uma tv de 1.234', 123400],
    ['quero uma tv de 1.234,56', 123456],
    ['quero um cabo de 12.50', 1250],
    ['quero um fone de 32,5', 3250],
    ['quero uma tv em 10x de 240', 240000],
    ['quero um iphone 15 de 5000', 500000],
    ['quero uma tv por R$ 2.400', 240000],
  ])('valor em "%s"', (text, cents) => {
    expect(parsePlanPhrase(text, TODAY)?.priceCents).toBe(cents)
  })

  it('número do nome e ano do carro não viram preço', () => {
    expect(parsePlanPhrase('quero um onix 2020', TODAY)).toMatchObject({
      title: 'Onix 2020',
      priceCents: null,
      details: { modelYear: 2020, condition: 'used' },
    })
    expect(parsePlanPhrase('quero um onix 2020 de 65 mil', TODAY)?.priceCents).toBe(6500000)
    expect(parsePlanPhrase('quero uma Biz 125 2024', TODAY)).toMatchObject({
      title: 'Biz 125 2024',
      priceCents: null,
    })
  })

  it.each([
    'quero saber quanto gastei',
    'quero pagar 50 de luz',
    'quanto gastei com viagem?',
    'vou no mercado',
    'celular 2400',
    'geladeira nova 2000 casas bahia',
    'almoço 32 inter',
    'uber 20',
    '',
  ])('"%s" é outra conversa', (text) => {
    expect(parsePlanPhrase(text, TODAY)).toBeNull()
  })

  it('frase vaga pergunta o quê, e depois quanto', () => {
    for (const text of ['quero comprar', 'quero comprar uma coisa']) {
      const draft = parsePlanPhrase(text, TODAY)
      expect(draft?.title).toBe('')
      expect(draft === null ? [] : draftQuestions(draft).map((q) => q.id)).toEqual([
        'what',
        'price',
      ])
    }
  })

  it('no máximo uma pergunta obrigatória quando já se sabe o quê', () => {
    const draft = parsePlanPhrase('quero trocar de carro', TODAY)
    const questions = draft === null ? [] : draftQuestions(draft)
    expect(questions.filter((q) => q.required).map((q) => q.id)).toEqual(['price'])
    expect(questions.map((q) => q.id)).toContain('trade_in')
  })
})

describe('respostas soltas', () => {
  it('valor e mês', () => {
    expect(moneyFromText('uns 40 mil')).toBe(4000000)
    expect(moneyFromText('R$ 1.234,56')).toBe(123456)
    expect(moneyFromText('não sei')).toBeNull()
    expect(monthFromText('dezembro', TODAY)).toBe('2026-12')
    expect(monthFromText('novembro', TODAY)).toBe('2027-11')
    expect(monthFromText('daqui a um ano', TODAY)).toBe('2027-12')
    expect(monthFromText('sei lá', TODAY)).toBeNull()
  })
})

describe('a IA só entende a frase', () => {
  const ai = (extra: Partial<AiPlan>): AiPlan => ({
    understood: true,
    kind: 'car',
    item: 'carango',
    priceText: null,
    targetText: null,
    replaces: false,
    ...extra,
  })
  const phrase = 'tô afim de um carango de 30 mil lá pra agosto'

  it('aceita o que está escrito na frase', () => {
    expect(
      planDraftFromAi(ai({ priceText: '30 mil', targetText: 'pra agosto' }), phrase, TODAY),
    ).toMatchObject({ title: 'Carango', kind: 'car', priceCents: 3000000, targetMonth: '2027-08' })
  })

  it('descarta preço, prazo e nome que ela inventou', () => {
    expect(
      planDraftFromAi(
        ai({ item: 'Fiat Uno', priceText: '45.000', targetText: 'em março' }),
        phrase,
        TODAY,
      ),
    ).toMatchObject({ title: '', priceCents: null, targetMonth: null })
    // "30" está na frase, "30 milhões" não.
    expect(planDraftFromAi(ai({ priceText: '30 milhões' }), phrase, TODAY)?.priceCents).toBeNull()
  })

  it('o esquema não aceita campo a mais, como um conselho', () => {
    expect(aiPlanSchema.safeParse({ ...ai({}), advice: 'compre' }).success).toBe(false)
    expect(planDraftFromAi(ai({ understood: false }), phrase, TODAY)).toBeNull()
  })

  it('o prompt é fixo: não leva dado da pessoa', () => {
    expect(AI_PLAN_TASK.system).not.toMatch(/\{|\$\{/)
    expect(AI_PLAN_TASK.jsonSchema.required).toEqual(Object.keys(aiPlanSchema.shape))
  })
})
