import { describe, expect, it } from 'vitest'

import type { Cents } from '../../money.ts'
import { answerPlanQuestion, parsePlanQuestion, type PlanQuery } from './ask.ts'
import { evaluatePlans } from './evaluate.ts'
import { DEFAULT_PLAN_SETTINGS, planFromStored, type StoredPlan } from './stored.ts'
import { lifeOf, months, plan, SETTINGS, TODAY } from './testing.ts'
import { renderPlan, type PlanTextContext } from './texts.ts'
import {
  planChange,
  planSnapshotSchema,
  renderChange,
  shouldNotifyChange,
  snapshotOf,
  type PlanSnapshot,
} from './track.ts'
import type { PlansInput } from './types.ts'

const car = plan({ id: 'carro', title: 'Onix 2020', kind: 'car', cents: 6500000 })
const trip = plan({
  id: 'chile',
  title: 'Viagem pro Chile',
  kind: 'trip',
  cents: 600000,
  priority: 2,
})
const input: PlansInput = {
  insights: lifeOf({ income: months(6, 800000), spending: months(6, 350000), cash: 3000000 }),
  plans: [car, trip],
  settings: SETTINGS,
}
const money = (cents: Cents) => `R$${String(cents)}`
const ctx: PlanTextContext = {
  today: TODAY,
  money,
  categoryName: () => 'Lazer',
  planTitle: (id) => input.plans.find((p) => p.id === id)?.title ?? '',
}

const query = (text: string, current: string | null = null): PlanQuery | null => {
  const match = parsePlanQuestion(text, input.plans, current)
  return match?.kind === 'query' ? match.query : null
}

describe('parsePlanQuestion', () => {
  it.each([
    ['meus planos', 'list', null],
    ['quando dá pra comprar o onix?', 'when', 'carro'],
    ['por que o carro ainda não?', 'why', 'carro'],
    ['quanto custa manter o carro?', 'cost', 'carro'],
    ['quanto preciso guardar por mês pro chile?', 'monthly', 'chile'],
    ['como adianto o carro?', 'faster', 'carro'],
    ['até quanto posso pagar no carro?', 'how_much', 'carro'],
    ['vale a pena financiar o onix?', 'payment', 'carro'],
    ['quanto falta pra viagem?', 'progress', 'chile'],
    ['vale a pena comprar o carro?', 'status', 'carro'],
  ])('%s', (text, intent, planId) => {
    expect(query(text)).toEqual({ intent, planId, cents: null })
  })

  it('"e se" leva o valor', () => {
    expect(query('e se o carro custar 50 mil?')).toEqual({
      intent: 'what_if_price',
      planId: 'carro',
      cents: 5000000,
    })
    expect(query('e se eu guardar 1500 por mês?', 'chile')).toEqual({
      intent: 'what_if_monthly',
      planId: 'chile',
      cents: 150000,
    })
    expect(query('e se o carro custar menos?')).toBeNull()
  })

  it('com dois planos parecidos, pergunta qual', () => {
    expect(parsePlanQuestion('como está o plano?', input.plans)).toMatchObject({
      kind: 'which',
      planIds: ['carro', 'chile'],
    })
  })

  it('pergunta de outra coisa segue para o Financin', () => {
    expect(query('quanto gastei com mercado?')).toBeNull()
    expect(query('quanto falta pro mês acabar?')).toBeNull()
    expect(parsePlanQuestion('quando dá?', [])).toBeNull()
  })
})

describe('answerPlanQuestion', () => {
  const ask = (text: string) => {
    const q = query(text)
    return q === null ? null : answerPlanQuestion(q, input, ctx)
  }

  it('todo valor do texto existe na avaliação', () => {
    for (const text of [
      'vale a pena comprar o carro?',
      'por que o carro ainda não?',
      'quanto custa manter o carro?',
      'vale a pena financiar o onix?',
      'até quanto posso pagar no carro?',
      'como adianto o carro?',
    ]) {
      const answer = ask(text)
      const known = JSON.stringify(answer?.evaluation)
      const said = [...(answer?.text ?? '').matchAll(/R\$(-?\d+)/g)].map((m) => m[1] ?? '')
      expect(said.length, text).toBeGreaterThan(0)
      for (const value of said)
        expect(known, `${text}: ${value}`).toMatch(new RegExp(`\\b${value}\\b`))
    }
  })

  it('"e se custar" refaz a conta sem mexer no plano', () => {
    const cheaper = ask('e se o carro custar 20 mil?')
    expect(cheaper?.evaluation?.cost?.priceCents).toBe(2000000)
    expect(ask('vale a pena comprar o carro?')?.evaluation?.cost?.priceCents).toBe(6500000)
  })

  it('a resposta com recomendação diz que é estimativa', () => {
    expect(ask('vale a pena comprar o carro?')?.text).toContain('É uma estimativa')
    expect(ask('quando dá pra comprar o carro?')?.text).toContain('É uma estimativa')
  })

  it('plano que não existe mais não responde', () => {
    expect(
      answerPlanQuestion({ intent: 'when', planId: 'sumiu', cents: null }, input, ctx),
    ).toBeNull()
  })

  it('sem travessão, sem bronca e curto', () => {
    for (const p of evaluatePlans(input).plans) {
      const text = renderPlan(p, ctx)
      expect(text).not.toMatch(/[—–]|undefined|null|NaN/)
      expect(text.split('\n').length).toBeLessThanOrEqual(7)
    }
  })
})

describe('acompanhar', () => {
  const base: PlanSnapshot = {
    on: '2026-12-15',
    month: '2027-08',
    ready: false,
    priceCents: 1000000,
    incomeCents: 300000,
    spendingCents: 200000,
    cashCents: 500000,
  }
  const later = (extra: Partial<PlanSnapshot>): PlanSnapshot => ({
    ...base,
    on: '2027-01-15',
    cashCents: 600000,
    ...extra,
  })

  it('o retrato passa pelo esquema que o banco guarda', () => {
    const result = evaluatePlans(input)
    const [first] = result.plans
    const snap = first === undefined ? null : snapshotOf(first, result.summary, TODAY)
    expect(planSnapshotSchema.parse(JSON.parse(JSON.stringify(snap)))).toEqual(snap)
  })

  it('juntar o esperado não é notícia', () => {
    expect(planChange(base, later({}))).toMatchObject({ kind: 'same', causes: [] })
  })

  it('atrasou: diz quanto e o que mais pesou', () => {
    const change = planChange(base, later({ month: '2027-11', spendingCents: 240000 }))
    expect(change).toMatchObject({ kind: 'later', months: 3 })
    expect(renderChange('Moto', change, ctx)).toBe(
      'Moto: atrasou 3 meses, agora é novembro de 2027. O que mais pesou: o gasto subiu R$40000 por mês.',
    )
  })

  it('não culpa o que ajudou', () => {
    const change = planChange(
      base,
      later({ month: '2027-10', incomeCents: 330000, priceCents: 1300000 }),
    )
    expect(change.causes).toEqual([{ code: 'price', diffCents: 300000 }])
  })

  it('chegou a hora, perdeu a data, ganhou data', () => {
    expect(planChange(base, later({ ready: true })).kind).toBe('ready')
    expect(planChange(base, later({ month: null })).kind).toBe('lost')
    expect(planChange({ ...base, month: null }, later({})).kind).toBe('found')
    expect(planChange({ ...base, ready: true }, later({})).kind).toBe('not_ready')
  })

  it('avisa só quando importa', () => {
    const today = '2027-01-15'
    const by = (months: string) => planChange(base, later({ month: months }))
    expect(shouldNotifyChange(by('2027-09'), null, today)).toBe(false)
    expect(shouldNotifyChange(by('2027-10'), null, today)).toBe(true)
    expect(shouldNotifyChange(by('2027-10'), '2027-01-05', today)).toBe(false)
    const near = planChange({ ...base, month: '2027-03' }, later({ month: '2027-04' }))
    expect(shouldNotifyChange(near, null, today)).toBe(true)
    // Ficar pronto passa na frente do intervalo.
    expect(shouldNotifyChange(planChange(base, later({ ready: true })), '2027-01-14', today)).toBe(
      true,
    )
  })
})

describe('planFromStored', () => {
  const stored: StoredPlan = {
    wishId: 'w1',
    title: 'Moto',
    amountCents: 1500000,
    kind: 'motorcycle',
    priority: 1,
    priceSource: 'fipe',
    priceAsOf: '2026-12-01',
    targetMonth: '2027-07-01',
    targetIsFirm: false,
    tradeInCents: 0,
    savedElsewhereCents: 0,
    chosenMonthlyCents: null,
    details: { kmPerMonth: 600, costs: { insurance: 9000 } },
    offers: [{ mode: 'financing', downPaymentCents: 300000, monthlyRateBp: 180, months: 36 }],
  }

  it('junta depósitos e a sobra do Fechamento, só os deste plano', () => {
    const result = planFromStored(
      stored,
      [
        { wishId: 'w1', amountCents: 50000 },
        { wishId: 'w1', amountCents: -10000 },
        { wishId: 'outro', amountCents: 99999 },
      ],
      [{ wishId: 'w1', amountCents: 20000 }],
    )
    expect(result).toMatchObject({
      id: 'w1',
      kind: 'motorcycle',
      depositedCents: 60000,
      targetMonth: '2027-07',
      details: { kmPerMonth: 600, costs: { insurance: 9000 } },
    })
    expect(result.offers).toHaveLength(1)
  })

  it('JSON estranho vira vazio, e o plano segue respondendo', () => {
    const result = planFromStored(
      { ...stored, details: { hack: 1 }, offers: 'x', kind: 'nave', priceSource: '?' },
      [],
    )
    expect(result).toMatchObject({ kind: 'generic', details: {}, offers: [] })
    expect(
      evaluatePlans({ ...input, plans: [result], settings: DEFAULT_PLAN_SETTINGS }).plans,
    ).toHaveLength(1)
  })
})
