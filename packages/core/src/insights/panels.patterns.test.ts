/**
 * Painéis de padrões, histórico, recordes e conquistas (plano dos painéis,
 * tabela 3.3). Dados inventados; cada valor esperado conferido à mão.
 */
import { describe, expect, it } from 'vitest'

import { ruleKeyOf } from '../import/normalize.ts'
import { feeKind, feeRefundKind } from '../recurring/fees.ts'
import {
  achievements,
  ACHIEVEMENTS,
  biggestPayment,
  biggestPurchase,
  feesAndInterest,
  firstAndLast,
  heatCalendar,
  heaviestMonths,
  ifSaved,
  noVariableStreak,
  records,
  salaryDuration,
  subscriptionChanges,
  topPlaces,
  weekdaySpend,
  weekendVsWeekday,
} from './panels.ts'
import { ACC, CAT, makeInput, row, transfer } from './test-input.ts'

describe('dia da semana e fim de semana', () => {
  // 07/12/2026 é segunda; 13/12 é domingo.
  const input = makeInput('2026-12-17', [
    row('2026-12-07', -1_000),
    row('2026-12-11', -3_000), // sexta
    row('2026-12-12', -2_000), // sábado
    row('2026-12-12', -500),
    ...transfer('2026-12-08', 99_000, ACC.bank, ACC.card, 'pag-fatura'),
  ])
  const week = { from: '2026-12-07', to: '2026-12-13' }

  it('média por dia da semana e o campeão', () => {
    const spend = weekdaySpend(input, week)
    expect(spend.top).toBe(5)
    expect(spend.days.find((d) => d.weekday === 6)).toEqual({
      weekday: 6,
      totalCents: 2_500,
      dayCount: 1,
      averageCents: 2_500,
    })
    expect(spend.days.find((d) => d.weekday === 2)?.totalCents).toBe(0) // terça da transferência
  })

  it('duas semanas: cada dia conta duas vezes', () => {
    const spend = weekdaySpend(input, { from: '2026-12-07', to: '2026-12-20' })
    expect(spend.days.every((d) => d.dayCount === 2)).toBe(true)
    expect(spend.days.find((d) => d.weekday === 5)?.averageCents).toBe(1_500)
  })

  it('fim de semana contra dia útil', () => {
    expect(weekendVsWeekday(input, week)).toEqual({
      weekendDailyAverageCents: 1_250,
      weekdayDailyAverageCents: 800,
      weekendDays: 2,
      weekdayDays: 5,
    })
  })

  it('sem gasto não tem campeão', () => {
    expect(weekdaySpend(makeInput('2026-12-17', []), week).top).toBeNull()
  })
})

describe('topPlaces e firstAndLast', () => {
  const input = makeInput('2026-12-17', [
    row('2026-10-01', -1_000, { description: 'UBER TRIP' }),
    row('2026-11-01', -1_200, { description: 'UBER *TRIP 2611' }),
    row('2026-12-01', -900, { description: 'UBER TRIP' }),
    row('2026-12-02', -5_000, { description: 'MERCADO BOM PRECO', categoryId: CAT.market }),
    row('2026-12-03', -2_000, { description: 'RESTAURANTE', categoryId: CAT.food }),
  ])
  const all = { from: '2026-01-01', to: '2026-12-17' }

  it('agrupa pela chave de regra, mais visitado primeiro, com o rótulo mais recente', () => {
    const places = topPlaces(input, all)
    expect(places[0]).toEqual({
      key: ruleKeyOf('UBER TRIP'),
      label: 'UBER TRIP',
      count: 3,
      totalCents: 3_100,
      firstOn: '2026-10-01',
      lastOn: '2026-12-01',
    })
    expect(places).toHaveLength(3)
  })

  it('primeira e última por lugar e por categoria (com as filhas)', () => {
    expect(firstAndLast(input, { kind: 'place', key: ruleKeyOf('UBER TRIP') ?? '' })).toEqual({
      firstOn: '2026-10-01',
      lastOn: '2026-12-01',
      count: 3,
      totalCents: 3_100,
    })
    expect(firstAndLast(input, { kind: 'category', categoryId: CAT.food })).toMatchObject({
      count: 5, // as linhas sem categoria explícita caem em Alimentação no fixture
      totalCents: 10_100,
    })
    expect(firstAndLast(input, { kind: 'category', categoryId: CAT.market })).toEqual({
      firstOn: '2026-12-02',
      lastOn: '2026-12-02',
      count: 1,
      totalCents: 5_000,
    })
    expect(firstAndLast(input, { kind: 'category', categoryId: CAT.health })).toBeNull()
  })
})

describe('feesAndInterest', () => {
  it('categoria de juros, cobrança achada pela descrição e estorno', () => {
    const juros = row('2026-11-12', -1_500, {
      accountId: ACC.card,
      categoryId: CAT.fees,
      description: 'JUROS ROTATIVO',
    })
    const iof = row('2026-12-03', -300, {
      categoryId: CAT.fun,
      description: 'IOF COMPRA INTERNACIONAL',
    })
    const estorno = row('2026-12-05', 500, { categoryId: CAT.fees, description: 'ESTORNO TARIFA' })
    const input = makeInput('2026-12-17', [juros, iof, estorno, row('2026-12-06', -700)])
    const fees = feesAndInterest(input, { from: '2026-11-01', to: '2026-12-17' })
    expect(fees.totalCents).toBe(1_300)
    expect(fees.byMonth).toEqual([
      { month: '2026-11', cents: 1_500 },
      { month: '2026-12', cents: -200 },
    ])
    expect(fees.items).toEqual([
      {
        transactionId: juros.id,
        occurredOn: '2026-11-12',
        cents: 1_500,
        kind: feeKind('JUROS ROTATIVO'),
      },
      { transactionId: iof.id, occurredOn: '2026-12-03', cents: 300, kind: 'iof' },
      {
        transactionId: estorno.id,
        occurredOn: '2026-12-05',
        cents: -500,
        kind: feeRefundKind('ESTORNO TARIFA'),
      },
    ])
  })
})

describe('heatCalendar', () => {
  it('um dia por data, faixas por quartis e o maior dia', () => {
    const input = makeInput('2026-12-17', [
      row('2026-12-02', -1_000),
      row('2026-12-03', -2_000),
      row('2026-12-04', -3_000),
      row('2026-12-05', -4_000),
    ])
    const heat = heatCalendar(input, { from: '2026-12-01', to: '2026-12-05' })
    expect(heat.thresholds).toEqual([1, 2_000, 3_000, 4_000])
    expect(heat.days.map((d) => d.level)).toEqual([0, 1, 2, 3, 4])
    expect(heat.maxDay).toEqual({ date: '2026-12-05', cents: 4_000 })
  })

  it('29 de fevereiro entra no calendário', () => {
    const input = makeInput('2028-03-01', [row('2028-02-29', -100)])
    const heat = heatCalendar(input, { from: '2028-02-28', to: '2028-03-01' })
    expect(heat.days.map((d) => d.date)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01'])
    expect(heat.days[1]).toEqual({ date: '2028-02-29', cents: 100, level: 4 })
  })

  it('sem gasto', () => {
    const heat = heatCalendar(makeInput('2026-12-17', []), { from: '2026-12-01', to: '2026-12-02' })
    expect(heat).toEqual({
      days: [
        { date: '2026-12-01', cents: 0, level: 0 },
        { date: '2026-12-02', cents: 0, level: 0 },
      ],
      maxDay: null,
      thresholds: [],
    })
  })
})

describe('subscriptionChanges', () => {
  const series = [
    row('2026-09-10', -3_990, { description: 'NETFLIX' }),
    row('2026-10-10', -3_990, { description: 'NETFLIX' }),
    row('2026-11-10', -3_990, { description: 'NETFLIX' }),
    row('2026-12-10', -4_490, { description: 'NETFLIX' }),
    row('2026-09-05', -2_190, { description: 'SPOTIFY' }),
    row('2026-10-05', -2_190, { description: 'SPOTIFY' }),
    row('2026-11-05', -2_190, { description: 'SPOTIFY' }),
    row('2026-12-05', -1_990, { description: 'SPOTIFY' }),
    row('2026-11-15', -2_790, { description: 'DISNEY PLUS' }),
    row('2026-12-15', -2_790, { description: 'DISNEY PLUS' }),
  ]

  it('nova, subiu e desceu', () => {
    expect(subscriptionChanges(makeInput('2026-12-17', series))).toEqual({
      added: [
        {
          key: 'disney plus',
          label: 'DISNEY PLUS',
          fromCents: null,
          toCents: 2_790,
          on: '2026-11-15',
        },
      ],
      priceUp: [
        { key: 'netflix', label: 'NETFLIX', fromCents: 3_990, toCents: 4_490, on: '2026-12-10' },
      ],
      priceDown: [
        { key: 'spotify', label: 'SPOTIFY', fromCents: 2_190, toCents: 1_990, on: '2026-12-05' },
      ],
    })
  })

  it('série ignorada não aparece', () => {
    const input = makeInput('2026-12-17', series, {
      recurring: [{ seriesKey: 'spotify', cadence: 'monthly', status: 'ignored' }],
    })
    expect(subscriptionChanges(input).priceDown).toEqual([])
  })
})

describe('noVariableStreak', () => {
  it('sequência atual e recorde; gasto fixo não quebra', () => {
    const input = makeInput('2026-12-17', [
      row('2026-12-01', -1_000),
      row('2026-12-05', -1_000),
      row('2026-12-08', -2_190, { categoryId: CAT.subs, description: 'SPOTIFY' }),
      row('2026-12-12', -1_000),
    ])
    expect(noVariableStreak(input)).toEqual({
      currentDays: 5,
      currentSince: '2026-12-13',
      bestDays: 6,
      bestFrom: '2026-12-06',
      bestTo: '2026-12-11',
    })
  })

  it('gasto hoje zera a atual; histórico vazio', () => {
    const input = makeInput('2026-12-17', [row('2026-12-10', -1), row('2026-12-17', -1)])
    expect(noVariableStreak(input)).toMatchObject({
      currentDays: 0,
      currentSince: null,
      bestDays: 6,
    })
    expect(noVariableStreak(makeInput('2026-12-17', []))).toEqual({
      currentDays: 0,
      currentSince: null,
      bestDays: 0,
      bestFrom: null,
      bestTo: null,
    })
  })
})

describe('biggestPurchase e biggestPayment', () => {
  const reimbursed = row('2026-12-01', -8_000, { description: 'JANTAR DA TURMA' })
  const onCard = row('2026-12-10', -3_000, { accountId: ACC.card, description: 'LOJA A' })
  const pix = row('2026-12-11', -3_000, { description: 'PIX ALUGUEL' })
  const input = makeInput(
    '2026-12-17',
    [
      reimbursed,
      onCard,
      pix,
      ...transfer('2026-12-12', 50_000, ACC.bank, ACC.card, 'pag-fatura'),
      ...transfer('2026-12-13', 70_000, ACC.bank, ACC.savings, 'guardar'),
    ],
    {
      reimbursements: [
        { expenseTransactionId: reimbursed.id, amountCents: 6_000, settledTransactionId: null },
      ],
    },
  )
  const dec = { from: '2026-12-01', to: '2026-12-17' }

  it('maior compra em qualquer conta; empate fica com a mais antiga', () => {
    expect(biggestPurchase(input, dec)).toEqual({
      transactionId: onCard.id,
      accountId: ACC.card,
      categoryId: CAT.food,
      occurredOn: '2026-12-10',
      cents: 3_000,
      description: 'LOJA A',
    })
  })

  it('conta fixa não ganha de uma compra; sozinha no período, aparece', () => {
    const rent = row('2026-12-10', -85_000, { description: 'ALUGUEL CENTRO' })
    const shoes = row('2026-12-11', -9_000, { description: 'SAPATARIA' })
    const fixed = makeInput('2026-12-17', [rent, shoes], {
      recurring: [{ seriesKey: 'aluguel centro', cadence: 'monthly', status: 'confirmed' }],
    })
    expect(biggestPurchase(fixed, dec)?.transactionId).toBe(shoes.id)
    expect(biggestPurchase(fixed, { from: '2026-12-10', to: '2026-12-10' })?.transactionId).toBe(
      rent.id,
    )
  })

  it('maior pagamento: só conta que não é cartão, sem transferência', () => {
    expect(biggestPayment(input, dec)?.transactionId).toBe(pix.id)
    expect(biggestPayment(input, { from: '2026-12-12', to: '2026-12-17' })).toBeNull()
  })
})

describe('heaviestMonths', () => {
  it('do mais pesado ao mais leve, sem mês antes do primeiro lançamento', () => {
    const input = makeInput('2026-12-17', [
      row('2026-10-20', -1_000),
      row('2026-11-05', -5_000),
      row('2026-12-31', -3_000), // 31/12 ainda é dezembro
      row('2027-01-01', -9_000), // fora do período
    ])
    expect(heaviestMonths(input, { from: '2026-09-01', to: '2026-12-31' })).toEqual([
      { month: '2026-11', cents: 5_000 },
      { month: '2026-12', cents: 3_000 },
      { month: '2026-10', cents: 1_000 },
    ])
  })
})

describe('records', () => {
  const base = [row('2026-10-05', -5_000), row('2026-11-10', -5_000), row('2026-12-15', -2_000)]

  it('empate: vence o mais antigo; nada recente', () => {
    const rec = records(makeInput('2026-12-17', base))
    expect(rec.biggestDay).toEqual({
      value: { date: '2026-10-05', cents: 5_000 },
      achievedOn: '2026-10-05',
      isRecent: false,
    })
    expect(rec.biggestPurchase?.value.occurredOn).toBe('2026-10-05')
    expect(rec.heaviestMonth).toEqual({
      value: { month: '2026-10', cents: 5_000 },
      achievedOn: '2026-10-05',
      isRecent: false,
    })
    expect(rec.lightestMonth).toEqual({
      value: { month: '2026-10', cents: 5_000 },
      achievedOn: '2026-10-31',
      isRecent: false,
    })
    // sem gasto de 06/10 a 09/11: 35 dias
    expect(rec.longestStreak).toEqual({
      value: { days: 35, from: '2026-10-06', to: '2026-11-09' },
      achievedOn: '2026-10-06',
      isRecent: false,
    })
  })

  it('recorde batido nos últimos 7 dias fica marcado como recente', () => {
    const rec = records(makeInput('2026-12-17', [...base, row('2026-12-16', -9_000)]))
    expect(rec.biggestDay).toEqual({
      value: { date: '2026-12-16', cents: 9_000 },
      achievedOn: '2026-12-16',
      isRecent: true,
    })
    // dezembro passou de 5000 no dia 16 (2000 + 9000)
    expect(rec.heaviestMonth).toEqual({
      value: { month: '2026-12', cents: 11_000 },
      achievedOn: '2026-12-16',
      isRecent: true,
    })
  })

  it('histórico vazio', () => {
    expect(records(makeInput('2026-12-17', []))).toEqual({
      biggestDay: null,
      biggestPurchase: null,
      heaviestMonth: null,
      lightestMonth: null,
      longestStreak: null,
    })
  })
})

describe('salaryDuration e ifSaved', () => {
  it('dias até o gasto alcançar o último salário', () => {
    const input = makeInput('2026-12-17', [
      row('2026-11-05', 300_000, { categoryId: CAT.salary }),
      row('2026-12-04', -50_000),
      row('2026-12-05', 200_000, { categoryId: CAT.salary }),
      row('2026-12-05', 9_999, { categoryId: CAT.extra }), // não é salário
      row('2026-12-06', -100_000),
      row('2026-12-10', -100_000),
    ])
    expect(salaryDuration(input)).toEqual({
      lastSalary: { date: '2026-12-05', cents: 200_000 },
      reachedOn: '2026-12-10',
      days: 5,
    })
  })

  it('sem salário e salário ainda não alcançado', () => {
    expect(salaryDuration(makeInput('2026-12-17', [row('2026-12-01', -1)]))).toEqual({
      lastSalary: null,
      reachedOn: null,
      days: null,
    })
    const input = makeInput('2026-12-17', [row('2026-12-05', 1_000, { categoryId: CAT.salary })])
    expect(salaryDuration(input)).toMatchObject({ reachedOn: null, days: null })
  })

  it('juros compostos ao dia com a taxa dos ajustes', () => {
    const input = makeInput('2026-12-17', [
      row('2025-12-17', -10_000, { categoryId: CAT.fun }), // 365 dias atrás
      row('2026-12-17', -5_000, { categoryId: CAT.fun }), // hoje: não rende
      row('2026-12-17', -9_000, { categoryId: CAT.food }),
    ])
    const period = { from: '2025-01-01', to: '2026-12-17' }
    expect(ifSaved(input, { kind: 'category', categoryId: CAT.fun }, period)).toEqual({
      spentCents: 15_000,
      wouldHaveCents: 16_450, // 10000 × 1,145 + 5000
      earnedCents: 1_450,
      yearlyRateBasisPoints: 1_450,
    })
  })
})

describe('achievements', () => {
  const card = { accountId: ACC.card }
  const input = makeInput('2026-12-17', [
    row('2026-09-05', 300_000, { categoryId: CAT.salary }),
    row('2026-09-06', -100_000),
    row('2026-09-07', -1_500),
    row('2026-09-08', -1_000),
    row('2026-09-20', -500, { categoryId: CAT.fees }),
    row('2026-10-05', 300_000, { categoryId: CAT.salary }),
    row('2026-10-06', -350_000),
    row('2026-10-07', -1_500),
    row('2026-10-08', -1_000),
    row('2026-10-09', -800),
    row('2026-10-10', -10_000, {
      ...card,
      installmentGroupId: 'g',
      installmentNumber: 1,
      installmentCount: 2,
    }),
    row('2026-11-05', 300_000, { categoryId: CAT.salary }),
    row('2026-11-06', -50_000),
    row('2026-11-07', -1_000),
    row('2026-11-10', -10_000, {
      ...card,
      installmentGroupId: 'g',
      installmentNumber: 2,
      installmentCount: 2,
    }),
    row('2026-12-05', 300_000, { categoryId: CAT.salary }),
    row('2026-12-06', -20_000),
  ])

  it('data em que cada uma liberou, na ordem fixa dos ids', () => {
    const list = achievements(input)
    expect(list.map((a) => a.id)).toEqual(ACHIEVEMENTS.map((a) => a.id))
    expect(Object.fromEntries(list.map((a) => [a.id, a.unlockedOn]))).toEqual({
      'mes-no-azul': '2026-09-30',
      'abaixo-da-media': '2026-11-30',
      'semana-sem-variavel': '2026-09-15',
      'mes-sem-juros': '2026-10-31',
      'salario-durou': '2026-10-05',
      'menos-gastinhos': '2026-11-30',
      'sem-parcela-nova': '2026-11-30',
      'um-ano-de-fin4n': null,
    })
    expect(list.find((a) => a.id === 'um-ano-de-fin4n')?.progress).toEqual({
      current: 103,
      target: 365,
    })
    expect(list.find((a) => a.id === 'semana-sem-variavel')?.progress).toEqual({
      current: 7,
      target: 7,
    })
  })

  it('um ano de histórico e histórico vazio', () => {
    const year = achievements(makeInput('2026-12-17', [row('2025-12-10', -1)]))
    expect(year.find((a) => a.id === 'um-ano-de-fin4n')?.unlockedOn).toBe('2026-12-10')
    const empty = achievements(makeInput('2026-12-17', []))
    expect(empty.every((a) => a.unlockedOn === null)).toBe(true)
  })
})
