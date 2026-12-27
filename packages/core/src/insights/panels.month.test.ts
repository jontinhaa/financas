/**
 * Painéis do mês e dos saldos (plano dos painéis, tabela 3.3). Dados
 * inventados; cada valor esperado está conferido à mão no comentário.
 */
import { describe, expect, it } from 'vitest'

import { ruleKeyOf } from '../import/normalize.ts'
import {
  bankBalances,
  categoryRanking,
  categoryShare,
  creditPosition,
  fixedVsVariable,
  installmentCommitments,
  monthlyAverages,
  monthProjection,
  moneyThrough,
  monthVsPrevious,
  sameMonthLastYear,
  smallExpenses,
} from './panels.ts'
import { ACC, CAT, makeInput, row, transfer } from './test-input.ts'

const DEC = { from: '2026-12-01', to: '2026-12-17' }

describe('categoryShare (pizza do mês)', () => {
  it('soma por categoria raiz, desconta estorno e ignora transferência e pagamento de fatura', () => {
    const input = makeInput('2026-12-17', [
      row('2026-12-02', -3000, { categoryId: CAT.food }),
      row('2026-12-03', -2000, { categoryId: CAT.market }), // filha de Alimentação
      row('2026-12-04', -1500, { categoryId: CAT.transport }),
      row('2026-12-05', -500, { categoryId: CAT.fun }),
      row('2026-12-06', 200, { categoryId: CAT.fun }), // estorno
      ...transfer('2026-12-07', 10_000, ACC.bank, ACC.card, 'pag-fatura'),
      ...transfer('2026-12-08', 4_000, ACC.bank, ACC.savings, 'guardar'),
    ])
    // total 6800; décimos 735,29 / 220,59 / 44,12 → 735 + 221 + 44 = 1000
    expect(categoryShare(input, DEC)).toEqual({
      totalCents: 6800,
      slices: [
        { categoryId: CAT.food, cents: 5000, shareTenths: 735, sharePercent: 74 },
        { categoryId: CAT.transport, cents: 1500, shareTenths: 221, sharePercent: 22 },
        { categoryId: CAT.fun, cents: 300, shareTenths: 44, sharePercent: 4 },
      ],
      other: null,
    })
  })

  it('com mais de 6 categorias mostra 5 e junta o resto em "outras"', () => {
    const input = makeInput('2026-12-17', [
      row('2026-12-01', -700, { categoryId: CAT.food }),
      row('2026-12-01', -600, { categoryId: CAT.transport }),
      row('2026-12-01', -500, { categoryId: CAT.fun }),
      row('2026-12-01', -400, { categoryId: CAT.subs }),
      row('2026-12-01', -300, { categoryId: CAT.fees }),
      row('2026-12-01', -200, { categoryId: CAT.health }),
      row('2026-12-01', -100, { categoryId: null }),
    ])
    const share = categoryShare(input, DEC)
    expect(share.totalCents).toBe(2800)
    expect(share.slices.map((s) => s.cents)).toEqual([700, 600, 500, 400, 300])
    expect(share.other).toEqual({
      categoryId: null,
      cents: 300,
      shareTenths: 107,
      sharePercent: 11,
    })
    const sum = share.slices.reduce((acc, s) => acc + s.cents, share.other?.cents ?? 0)
    expect(sum).toBe(share.totalCents)
    const tenths = share.slices.reduce(
      (acc, s) => acc + s.shareTenths,
      share.other?.shareTenths ?? 0,
    )
    expect(tenths).toBe(1000)
  })

  it('reembolso parcial: só a parte que ficou com ele conta', () => {
    const expense = row('2026-12-05', -10_000, { categoryId: CAT.food })
    const settle = row('2026-12-08', 4_000, { categoryId: CAT.extra })
    const input = makeInput('2026-12-17', [expense, settle], {
      reimbursements: [
        { expenseTransactionId: expense.id, amountCents: 4_000, settledTransactionId: settle.id },
      ],
    })
    expect(categoryShare(input, DEC).totalCents).toBe(6_000)
  })

  it('histórico vazio', () => {
    expect(categoryShare(makeInput('2026-12-17', []), DEC)).toEqual({
      totalCents: 0,
      slices: [],
      other: null,
    })
  })
})

describe('categoryRanking', () => {
  it('ordena, conta e compara com o período anterior de mesmo tamanho', () => {
    const input = makeInput('2026-12-17', [
      row('2026-12-02', -3000, { categoryId: CAT.food }),
      row('2026-12-03', -2000, { categoryId: CAT.market }),
      row('2026-12-04', -1500, { categoryId: CAT.transport }),
      // período anterior: 14/11 a 30/11 (17 dias)
      row('2026-11-20', -1000, { categoryId: CAT.transport }),
      row('2026-11-14', -800, { categoryId: CAT.fun }),
      row('2026-11-13', -999, { categoryId: CAT.fun }), // fora dos dois períodos
    ])
    const ranking = categoryRanking(input, DEC)
    expect(ranking).toEqual({
      totalCents: 6500,
      items: [
        { categoryId: CAT.food, cents: 5000, count: 2, previousCents: 0, diffCents: 5000 },
        { categoryId: CAT.transport, cents: 1500, count: 1, previousCents: 1000, diffCents: 500 },
        { categoryId: CAT.fun, cents: 0, count: 0, previousCents: 800, diffCents: -800 },
      ],
    })
    expect(ranking.items.reduce((acc, i) => acc + i.cents, 0)).toBe(ranking.totalCents)
  })
})

describe('moneyThrough (quanto passou por mim)', () => {
  it('entrou e saiu sem transferência nem dinheiro de reembolso', () => {
    const expense = row('2026-12-05', -10_000, { categoryId: CAT.food })
    const settle = row('2026-12-08', 4_000, { categoryId: CAT.extra })
    const input = makeInput(
      '2026-12-17',
      [
        row('2026-12-05', 300_000, { categoryId: CAT.salary }),
        expense,
        settle,
        ...transfer('2026-12-09', 50_000, ACC.bank, ACC.savings, 'guardar'),
        ...transfer('2026-12-10', 7_000, ACC.bank, ACC.card, 'pag-fatura'),
      ],
      {
        reimbursements: [
          { expenseTransactionId: expense.id, amountCents: 4_000, settledTransactionId: settle.id },
        ],
      },
    )
    expect(moneyThrough(input, DEC)).toEqual({
      inCents: 300_000,
      outCents: 6_000,
      netCents: 294_000,
    })
  })
})

describe('monthProjection', () => {
  const history = [
    row('2026-09-02', -30_000),
    row('2026-10-10', -31_000),
    row('2026-11-10', -20_000),
    row('2026-11-25', -12_000),
  ]

  it('gasto até hoje mais o que os outros meses gastaram depois deste dia', () => {
    const input = makeInput('2026-12-17', [
      ...history,
      row('2026-12-03', -20_000),
      // parcela já gravada para depois de hoje
      row('2026-12-20', -1_000, {
        accountId: ACC.card,
        installmentGroupId: 'g',
        installmentNumber: 2,
        installmentCount: 2,
      }),
    ])
    // média 31000, 27000 até o dia 17: costumam sair mais 4000, além da parcela marcada
    expect(monthProjection(input)).toEqual({
      month: '2026-12',
      spentSoFarCents: 20_000,
      projectedCents: 25_000,
      rest: { scheduledCents: 1_000, openCents: 0, rhythmCents: 4_000 },
      averageCents: 31_000,
      averageMonths: ['2026-09', '2026-10', '2026-11'],
    })
  })

  it('a conta conhecida em aberto soma, e sai do ritmo dos outros meses (ADR 0055)', () => {
    const rent = (on: string) => row(on, -10_000, { description: 'ALUGUEL CASA' })
    const input = makeInput(
      '2026-12-17',
      [
        ...history,
        rent('2026-09-20'),
        rent('2026-10-20'),
        rent('2026-11-20'),
        row('2026-12-03', -20_000),
      ],
      {
        commitments: {
          month: '2026-12',
          open: [{ label: 'Aluguel', on: '2026-12-20', cents: 10_500, accountId: null }],
          known: [{ seriesKey: 'aluguel casa', cents: 10_500 }],
          paidIds: new Set(),
        },
      },
    )
    // Sem a separação, o aluguel contaria duas vezes: 10500 em aberto e 10000 no ritmo.
    expect(monthProjection(input)).toMatchObject({
      projectedCents: 20_000 + 10_500 + 4_000,
      rest: { scheduledCents: 0, openCents: 10_500, rhythmCents: 4_000 },
      averageCents: 41_000,
    })
  })

  it('sem histórico, segue o ritmo do próprio mês', () => {
    const input = makeInput('2026-12-10', [row('2026-12-02', -10_000)])
    // 10000 em 10 dias → 31000 no mês
    expect(monthProjection(input)).toMatchObject({ projectedCents: 31_000, averageCents: 0 })
  })

  it('29 de fevereiro: o mês acabou, a projeção é o gasto', () => {
    const input = makeInput('2028-02-29', [row('2028-01-10', -9_000), row('2028-02-29', -5_000)])
    expect(monthProjection(input)).toEqual({
      month: '2028-02',
      spentSoFarCents: 5_000,
      projectedCents: 5_000,
      rest: { scheduledCents: 0, openCents: 0, rhythmCents: 0 },
      averageCents: 9_000,
      averageMonths: ['2028-01'],
    })
  })
})

describe('fixedVsVariable', () => {
  it('fixo = conta que volta confirmada + Assinaturas; ignorada continua variável', () => {
    const input = makeInput(
      '2026-12-17',
      [
        row('2026-12-03', -5_590, { categoryId: CAT.fun, description: 'NETFLIX' }),
        row('2026-12-04', -2_190, { categoryId: CAT.subs, description: 'SPOTIFY' }),
        row('2026-12-05', -1_200, { categoryId: CAT.food, description: 'PADARIA' }),
      ],
      {
        recurring: [
          { seriesKey: 'netflix', cadence: 'monthly', status: 'confirmed' },
          { seriesKey: 'padaria', cadence: 'monthly', status: 'ignored' },
        ],
      },
    )
    expect(fixedVsVariable(input, DEC)).toEqual({
      fixedCents: 7_780,
      variableCents: 1_200,
      fixedItems: [
        { key: 'netflix', label: 'NETFLIX', cents: 5_590 },
        { key: 'spotify', label: 'SPOTIFY', cents: 2_190 },
      ],
    })
  })
})

describe('smallExpenses (gastinhos)', () => {
  it('até R$ 20, sem estorno, com os lugares', () => {
    const input = makeInput('2026-12-17', [
      row('2026-12-02', -2_000, { description: 'CAFE CENTRAL' }),
      row('2026-12-03', -2_001, { description: 'CAFE CENTRAL' }), // passou do limite
      row('2026-12-04', -500, { description: 'PADARIA SAO JOSE' }),
      row('2026-12-05', -300, { description: 'PADARIA SAO JOSE' }),
      row('2026-12-06', 100, { categoryId: CAT.food, description: 'PADARIA SAO JOSE' }), // estorno
    ])
    const small = smallExpenses(input, DEC)
    expect(small.count).toBe(3)
    expect(small.totalCents).toBe(2_800)
    expect(small.topPlaces[0]).toEqual({
      key: ruleKeyOf('PADARIA SAO JOSE'),
      label: 'PADARIA SAO JOSE',
      count: 2,
      totalCents: 800,
      firstOn: '2026-12-04',
      lastOn: '2026-12-05',
    })
  })
})

describe('monthVsPrevious e sameMonthLastYear', () => {
  const input = makeInput('2026-12-17', [
    row('2025-12-10', -2_000, { categoryId: CAT.food }),
    row('2026-11-10', -3_000, { categoryId: CAT.food }),
    row('2026-11-30', -1_000, { categoryId: CAT.transport }),
    row('2026-12-01', -5_000, { categoryId: CAT.market }),
    row('2026-12-31', -100, { categoryId: CAT.fun }), // depois de hoje, ainda dezembro
    row('2027-01-01', -7_000, { categoryId: CAT.fun }), // virada do ano: já é janeiro
  ])

  it('mês corrente contra o anterior: os dois só até o dia de hoje', () => {
    // O gasto marcado para o dia 31 e o de 30 de novembro ficam de fora.
    expect(monthVsPrevious(input, '2026-12')).toEqual({
      month: '2026-12',
      previousMonth: '2026-11',
      totalCents: 5_000,
      previousTotalCents: 3_000,
      untilDay: 17,
      categories: [
        { categoryId: CAT.food, currentCents: 5_000, averageCents: 3_000, diffCents: 2_000 },
      ],
    })
  })

  it('dia 31 contra um mês de 30 dias usa o mês inteiro', () => {
    const last = makeInput('2026-12-31', [
      row('2026-11-30', -1_000, { categoryId: CAT.food }),
      row('2026-12-31', -100, { categoryId: CAT.food }),
    ])
    expect(monthVsPrevious(last, '2026-12')).toMatchObject({
      totalCents: 100,
      previousTotalCents: 1_000,
    })
  })

  it('virada de ano: janeiro compara com dezembro', () => {
    expect(monthVsPrevious(input, '2027-01')).toMatchObject({
      previousMonth: '2026-12',
      totalCents: 7_000,
      previousTotalCents: 5_100,
      untilDay: null,
    })
  })

  it('mesmo mês do ano passado', () => {
    expect(sameMonthLastYear(input, '2026-12')).toEqual({
      month: '2026-12',
      lastYearMonth: '2025-12',
      totalCents: 5_000,
      lastYearTotalCents: 2_000,
      untilDay: 17,
      categories: [{ categoryId: CAT.food, cents: 5_000, lastYearCents: 2_000 }],
    })
  })
})

describe('bankBalances', () => {
  it('abertura mais lançamentos, sem cartão nem conta arquivada', () => {
    const input = makeInput('2026-12-17', [
      row('2026-12-02', -3_000),
      ...transfer('2026-12-03', 10_000, ACC.bank, ACC.card, 'pag-fatura'),
      row('2026-12-04', -999, { accountId: ACC.card }),
      row('2026-12-05', -1, { accountId: ACC.old }),
    ])
    expect(bankBalances(input)).toEqual({
      accounts: [
        { accountId: ACC.bank, balanceCents: 87_000 },
        { accountId: ACC.savings, balanceCents: 50_000 },
      ],
      totalCents: 137_000,
    })
  })

  it('lançamento agendado para depois de hoje ainda não sai do saldo', () => {
    const input = makeInput('2026-12-17', [row('2026-12-17', -3_000), row('2026-12-20', -5_000)])
    expect(bankBalances(input).accounts[0]).toEqual({ accountId: ACC.bank, balanceCents: 97_000 })
  })
})

describe('cartão: creditPosition e installmentCommitments', () => {
  // Fecha dia 25, vence dia 1. Hoje 17/12: fatura aberta 25/11 a 24/12, vence 01/01.
  const card = (on: string, cents: number, extra = {}) =>
    row(on, cents, { accountId: ACC.card, ...extra })
  const rows = [
    card('2026-11-20', -5_000),
    ...transfer('2026-12-01', 5_000, ACC.bank, ACC.card, 'pag-fatura'),
    card('2026-12-10', -3_000),
    card('2026-12-12', 500, { categoryId: CAT.food }), // estorno
    card('2026-12-10', -2_000, {
      installmentGroupId: 'g1',
      installmentNumber: 1,
      installmentCount: 2,
    }),
    card('2027-01-10', -2_000, {
      installmentGroupId: 'g1',
      installmentNumber: 2,
      installmentCount: 2,
    }),
  ]

  it('fatura aberta, limite usado e datas', () => {
    expect(creditPosition(makeInput('2026-12-17', rows))).toEqual({
      cards: [
        {
          accountId: ACC.card,
          openStatementCents: 4_500,
          usedLimitCents: 6_500, // 4500 aberta + 2000 parcela futura
          limitCents: 500_000,
          closesOn: '2026-12-25',
          dueOn: '2027-01-01',
        },
      ],
      totalOpenCents: 4_500,
    })
  })

  it('parcelas futuras gravadas e as que o banco ainda não trouxe', () => {
    const input = makeInput('2026-12-17', [
      ...rows,
      // grupo de 3 com só a 1ª gravada (fatura de dezembro)
      card('2026-11-10', -1_500, {
        installmentGroupId: 'g2',
        installmentNumber: 1,
        installmentCount: 3,
      }),
    ])
    // g2: a 2ª devia ter caído em 10/12 e não veio (fica de fora daqui); a
    // 3ª, de 10/01, vai para a fatura de fevereiro com a 2ª da g1
    expect(installmentCommitments(input)).toEqual({
      byStatement: [{ accountId: ACC.card, month: '2027-02', cents: 3_500 }],
      totalCents: 3_500,
    })
    // limite: 6500 de antes + 1500 da g2 gravada + 3000 projetadas em faturas
    // que ainda não fecharam (a 2ª conta: o banco põe na fatura aberta)
    expect(creditPosition(input).cards[0]?.usedLimitCents).toBe(11_000)
  })

  it('parcela projetada para depois de hoje conta mesmo na fatura aberta', () => {
    const input = makeInput('2026-12-17', [
      // 1ª de 2 em 20/11 (fatura de dezembro): a 2ª cai em 20/12, fatura aberta
      card('2026-11-20', -4_000, {
        installmentGroupId: 'g3',
        installmentNumber: 1,
        installmentCount: 2,
      }),
    ])
    expect(installmentCommitments(input)).toEqual({
      byStatement: [{ accountId: ACC.card, month: '2027-01', cents: 4_000 }],
      totalCents: 4_000,
    })
  })

  it('sem cartão cadastrado', () => {
    const input = makeInput('2026-12-17', [], { accounts: [] })
    expect(creditPosition(input)).toEqual({ cards: [], totalOpenCents: 0 })
    expect(installmentCommitments(input)).toEqual({ byStatement: [], totalCents: 0 })
  })
})

describe('monthlyAverages', () => {
  it('saldo dos bancos no fim de cada mês fechado e gasto no crédito pela data da compra', () => {
    const input = makeInput('2026-12-17', [
      row('2026-09-05', 10_000), // receita no banco
      row('2026-10-05', -4_000),
      row('2026-10-30', -2_000, { accountId: ACC.card }), // fatura de novembro, mas gasto de outubro
      row('2026-11-02', -1_000, { accountId: ACC.card }),
      ...transfer('2026-11-10', 2_000, ACC.bank, ACC.card, 'pag-fatura'),
      row('2026-12-02', -9_999), // mês aberto: fica de fora
    ])
    // bancos começam em 150000 (100000 + 50000)
    expect(monthlyAverages(input, 3)).toEqual({
      months: 3,
      bankEndBalanceAverageCents: 156_667, // (160000 + 156000 + 154000) / 3, arredondado
      creditSpendAverageCents: 1_000,
      series: [
        { month: '2026-09', bankEndBalanceCents: 160_000, creditSpendCents: 0 },
        { month: '2026-10', bankEndBalanceCents: 156_000, creditSpendCents: 2_000 },
        { month: '2026-11', bankEndBalanceCents: 154_000, creditSpendCents: 1_000 },
      ],
    })
  })

  it('mês com um só lançamento e quantidade inválida', () => {
    const input = makeInput('2026-12-17', [row('2026-11-15', -500, { accountId: ACC.card })])
    expect(monthlyAverages(input, 6)).toMatchObject({ months: 1, creditSpendAverageCents: 500 })
    expect(() => monthlyAverages(input, 0)).toThrow(RangeError)
  })
})
