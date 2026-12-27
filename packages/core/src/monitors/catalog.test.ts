import { describe, expect, it } from 'vitest'

import { PERSONAS, renderAlert, type RenderContext } from './catalog.ts'
import type { AlertPayload } from './payload.ts'
import { id } from './testing.ts'

/** Formatação só para o teste, sem ponto flutuante: 12345 → "R$ 123,45". */
const money = (cents: number) =>
  `R$ ${String(Math.trunc(cents / 100))},${String(Math.abs(cents) % 100).padStart(2, '0')}`

const names = new Map([
  [id('mercado'), 'Mercado'],
  [id('lazer'), 'Lazer'],
  [id('delivery'), 'Delivery'],
])
const ctx: RenderContext = {
  money,
  categoryName: (categoryId) => names.get(categoryId) ?? 'Uma categoria',
  accountName: () => 'Inter',
  transactionLabel: () => 'Netflix',
  wishLabel: () => 'Fone',
}

const delta = (name: string, currentCents: number, averageCents: number) => ({
  categoryId: id(name),
  currentCents,
  averageCents,
})

const samples: AlertPayload[] = [
  {
    type: 'duplicate_charge',
    accountId: id('conta'),
    amountCents: 5590,
    transactions: [
      { id: id('a'), occurredOn: '2026-12-03' },
      { id: id('b'), occurredOn: '2026-12-04' },
    ],
  },
  {
    type: 'unusual_spend',
    transactionId: id('a'),
    categoryId: id('mercado'),
    occurredOn: '2026-12-08',
    amountCents: 48000,
    typicalCents: 12000,
  },
  {
    type: 'budget_threshold',
    categoryId: id('lazer'),
    month: '2026-12',
    level: 80,
    plannedCents: 30000,
    spentCents: 24000,
  },
  {
    type: 'budget_threshold',
    categoryId: id('lazer'),
    month: '2026-12',
    level: 100,
    plannedCents: 30000,
    spentCents: 31500,
  },
  {
    type: 'trends',
    month: '2026-12',
    untilDay: 15,
    items: [delta('delivery', 29000, 20000), delta('lazer', 16000, 10000)],
  },
  {
    type: 'monthly_close',
    month: '2026-11',
    spentCents: 320000,
    incomeCents: 500000,
    averageSpentCents: 335000,
    up: [delta('mercado', 130000, 100000)],
    down: [delta('lazer', 10000, 20000)],
    overBudget: [{ categoryId: id('mercado'), plannedCents: 120000, spentCents: 130000 }],
    nextMonthEstimateCents: 326667,
  },
  {
    type: 'wish_check',
    wishId: id('fone'),
    amountCents: 30000,
    remindOn: '2026-12-20',
  },
  {
    type: 'recurring_change',
    change: 'new',
    transactionId: id('max2'),
    previousTransactionId: id('max1'),
    amountCents: 2990,
    previousAmountCents: 2990,
    nextOn: '2027-01-03',
  },
  {
    type: 'annual_bill',
    seriesId: id('ipva'),
    transactionId: id('ipva-tx'),
    amountCents: 126000,
    lastOn: '2026-01-14',
    dueOn: '2027-01-14',
  },
  {
    type: 'fee_spotted',
    transactionId: id('anuidade'),
    kind: 'annual_fee',
    amountCents: 2000,
    occurredOn: '2026-12-05',
  },
  {
    type: 'month_focus',
    month: '2026-12',
    categoryId: id('delivery'),
    count: 4,
    maxCount: 4,
    spentCents: 16800,
    stage: 'at',
    daysLeft: 9,
  },
  {
    type: 'month_focus',
    month: '2026-12',
    categoryId: id('delivery'),
    count: 5,
    maxCount: 4,
    spentCents: 21200,
    stage: 'over',
    daysLeft: 3,
  },
]

describe('renderAlert', () => {
  it('fala com o número e na voz do personagem', () => {
    const texts = samples.map((p) => renderAlert(p, ctx))
    expect(texts.map((t) => t.persona.name)).toEqual([
      'Coruja',
      'Onça',
      'Jabuti',
      'Jabuti',
      'Arara',
      'Pirarucu',
      'Preguiça',
      'Boto',
      'Formiga',
      'Morcego',
      'Pirarucu',
      'Pirarucu',
    ])
    expect(texts[0]?.body).toBe(
      'Netflix de R$ 55,90 apareceu duas vezes na conta Inter, em 03/12 e 04/12. Se foi engano, apague uma delas e fale com o banco. 🦉',
    )
    expect(texts[2]?.title).toBe('Lazer chegou a 80% do teto')
    expect(texts[3]?.body).toContain('R$ 15,00 acima do teto de R$ 300,00')
    expect(texts[4]?.body).toContain('Delivery (+R$ 90,00) e Lazer (+R$ 60,00) vieram acima')
    expect(texts[5]?.title).toBe('Novembro fechou')
    expect(texts[5]?.body).toContain('Ficou R$ 150,00 abaixo da média, mandou bem.')
    expect(texts[5]?.body).toContain('Lazer (-R$ 100,00)')
    expect(texts[5]?.body).toContain('dezembro vai em uns R$ 3266,67')
    expect(texts[6]?.body).toBe(
      'Fone de R$ 300,00 está esperando a sua decisão. Dá pra dizer que ainda quer, que desistiu ou que já comprou. 🦥',
    )
    expect(texts[6]?.action).toEqual({ kind: 'wish', id: id('fone') })
    expect(texts[5]?.action).toEqual({ kind: 'closing', month: '2026-11' })
    expect(texts[5]?.body).toContain('Dá pra fazer o fechamento no app')
    expect(texts[10]?.title).toBe('Foco do mês no limite')
    expect(texts[10]?.body).toBe(
      'Delivery chegou a 4 de 4 vezes em dezembro, R$ 168,00 no total. Faltam 9 dias para o mês virar: dá pra segurar até lá ou rever o foco no app. 🐟',
    )
    expect(texts[10]?.action).toEqual({ kind: 'closing', month: '2026-11' })
    expect(texts[11]?.title).toBe('Foco do mês passou')
    expect(texts[11]?.body).toContain('foi a 5 vezes em dezembro, uma a mais que as 4 combinadas')
    expect(texts[11]?.body).toContain('O fechamento de dezembro conta como foi')
  })

  it('segue as regras de voz: um emoji no máximo, sempre um número, nunca bronca', () => {
    const scolding = /culpa|vergonha|irrespons|absurd|descontrol|de novo|pare de|você precisa/i
    for (const payload of samples) {
      const { title, body } = renderAlert(payload, ctx)
      const text = `${title} ${body}`
      expect(text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0).toBeLessThanOrEqual(1)
      expect(text).toMatch(/\d/)
      expect(text).not.toMatch(scolding)
    }
  })

  it('sem a descrição nem a conta, fala de um jeito genérico; mesmo dia vira "no dia"', () => {
    const [duplicate] = samples
    if (duplicate?.type !== 'duplicate_charge') throw new Error('amostra fora de ordem')
    const sameDay = {
      ...duplicate,
      transactions: [
        { id: id('a'), occurredOn: '2026-12-03' },
        { id: id('b'), occurredOn: '2026-12-03' },
      ],
    } satisfies AlertPayload
    const { body, action } = renderAlert(sameDay, { money, categoryName: () => 'x' })
    expect(body).toBe(
      'Uma cobrança de R$ 55,90 apareceu duas vezes, no dia 03/12. Se foi engano, apague uma delas e fale com o banco. 🦉',
    )
    expect(action).toEqual({ kind: 'transaction', id: id('b') })
  })

  it('teto batido certinho não diz "R$ 0,00 acima"', () => {
    const { body } = renderAlert(
      {
        type: 'budget_threshold',
        categoryId: id('lazer'),
        month: '2026-12',
        level: 100,
        plannedCents: 30000,
        spentCents: 30000,
      },
      ctx,
    )
    expect(body).toContain('bateu o teto de R$ 300,00 certinho')
  })

  it('foco de 1 vez e último dia do mês falam no singular e sem "até lá"', () => {
    const base = {
      type: 'month_focus',
      month: '2026-12',
      categoryId: id('delivery'),
      spentCents: 4500,
      daysLeft: 0,
    } as const
    const at = renderAlert({ ...base, count: 1, maxCount: 1, stage: 'at' }, ctx)
    expect(at.body).toContain('chegou ao limite de 1 vez em dezembro')
    expect(at.body).toContain('Hoje é o último dia do mês: é só não gastar mais nisso hoje.')
    expect(at.body).not.toContain('até lá')
    const over = renderAlert({ ...base, count: 2, maxCount: 1, stage: 'over' }, ctx)
    expect(over.body).toContain('uma a mais que a 1 combinada')
  })

  it('cada vigia tem um personagem com chave no formato da coluna persona', () => {
    for (const persona of Object.values(PERSONAS)) {
      expect(persona.key).toMatch(/^[a-z_]{2,30}$/)
    }
  })
})
