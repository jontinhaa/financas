import { describe, expect, it } from 'vitest'

import { answerPlan, planFromDraft } from './draft.ts'
import { evaluatePlans, savingReaches } from './evaluate.ts'
import { parsePlanPhrase } from './phrase.ts'
import { lifeOf, months, plan, SETTINGS, TODAY } from './testing.ts'

const draftOf = (phrase: string) => {
  const draft = parsePlanPhrase(phrase, TODAY)
  if (draft === null) throw new Error(phrase)
  return planFromDraft(draft, { id: 'novo', priority: 1, today: TODAY })
}

describe('da frase ao plano, uma resposta por vez', () => {
  it('"quero um carro" recebe o preço e os custos', () => {
    const car = draftOf('quero um carro')
    expect(car).toMatchObject({ title: 'Carro', kind: 'car', price: null })
    const priced = answerPlan(car, 'price', 'uns 40 mil', TODAY)
    expect(priced?.price).toEqual({ cents: 4000000, source: 'typed', asOf: TODAY })
    const insured = priced === null ? null : answerPlan(priced, 'insurance', '180', TODAY)
    const driven = insured === null ? null : answerPlan(insured, 'km', '1.200 km', TODAY)
    const swapped = driven === null ? null : answerPlan(driven, 'replaced', 'não gasto', TODAY)
    expect(swapped?.details).toEqual({ costs: { insurance: 18000, replaced: 0 }, kmPerMonth: 1200 })
  })

  it('a resposta do quê também pode trazer o preço e a data', () => {
    const vague = draftOf('quero comprar uma coisa')
    expect(vague.title).toBe('')
    expect(answerPlan(vague, 'what', 'viagem pro Chile em julho por 8 mil', TODAY)).toMatchObject({
      kind: 'trip',
      price: { cents: 800000 },
      targetMonth: '2027-07',
    })
    expect(answerPlan(vague, 'what', 'violão', TODAY)).toMatchObject({ title: 'Violão' })
  })

  it('resposta que não dá para ler pergunta de novo', () => {
    const car = draftOf('quero um carro')
    expect(answerPlan(car, 'price', 'sei lá', TODAY)).toBeNull()
    expect(answerPlan(car, 'price', 'nada', TODAY)).toBeNull()
    expect(answerPlan(car, 'when', 'um dia', TODAY)).toBeNull()
    expect(answerPlan(car, 'km', 'bastante', TODAY)).toBeNull()
  })
})

describe('savingReaches', () => {
  it('dá a mesma data que a avaliação completa', () => {
    const trip = plan({
      kind: 'trip',
      cents: 600000,
      chosenMonthlyCents: 50000,
      depositedCents: 90000,
    })
    const [full] = evaluatePlans({
      insights: lifeOf({ income: months(6, 400000), spending: months(6, 300000), cash: 1000000 }),
      plans: [trip],
      settings: SETTINGS,
    }).plans
    const where = { state: 'PA', today: TODAY }
    expect(savingReaches(trip, 50000, where)).toBe(full?.contribution?.chosenReaches)
    expect(savingReaches(trip, 0, where)).toBeNull()
    const slow = savingReaches(trip, 20000, where)
    const fast = savingReaches(trip, 100000, where)
    expect((fast ?? '') < (slow ?? '')).toBe(true)
  })
})
