import { describe, expect, it } from 'vitest'

import { budgetThresholds } from './budgetThreshold.ts'
import { monitorContext } from './context.ts'
import { duplicateCharges } from './duplicateCharge.ts'
import { monthlyClose } from './monthlyClose.ts'
import { runMonitors } from './runMonitors.ts'
import { ACCOUNT, id, input, rule, tx } from './testing.ts'
import { trends } from './trends.ts'
import { unusualSpends } from './unusualSpend.ts'

describe('Coruja: cobrança repetida', () => {
  it('pega o mesmo valor e a mesma descrição em até 3 dias, ignorando prefixo e data', () => {
    const a = tx('2026-12-08', -5590, 'lazer', { description: 'PIX ENVIADO 08/12 Netflix Com' })
    const b = tx('2026-12-09', -5590, 'lazer', { description: 'Netflix.com' })
    const [finding, ...rest] = duplicateCharges(input({ transactions: [a, b] }))
    expect(rest).toEqual([])
    expect(finding?.dedupeKey).toBe(`dup:${[a.id, b.id].sort().join(':')}`)
    expect(finding?.payload).toEqual({
      type: 'duplicate_charge',
      accountId: ACCOUNT,
      amountCents: 5590,
      transactions: [
        { id: a.id, occurredOn: '2026-12-08' },
        { id: b.id, occurredOn: '2026-12-09' },
      ],
    })
  })

  it('não confunde parcela, transferência, outra conta, entrada nem 4 dias de distância', () => {
    const group = id('grupo')
    const cases = [
      [
        tx('2026-12-08', -1000, null, { description: 'Loja', installmentGroupId: group }),
        tx('2026-12-09', -1000, null, { description: 'Loja', installmentGroupId: group }),
      ],
      [
        tx('2026-12-08', -1000, null, { description: 'Loja', transferId: id('t1') }),
        tx('2026-12-09', -1000, null, { description: 'Loja', transferId: id('t2') }),
      ],
      [
        tx('2026-12-08', -1000, null, { description: 'Loja' }),
        tx('2026-12-09', -1000, null, { description: 'Loja', accountId: id('outra') }),
      ],
      [
        tx('2026-12-08', 1000, null, { description: 'Loja' }),
        tx('2026-12-09', 1000, null, { description: 'Loja' }),
      ],
      [
        tx('2026-12-04', -1000, null, { description: 'Loja' }),
        tx('2026-12-08', -1000, null, { description: 'Loja' }),
      ],
    ]
    for (const transactions of cases) {
      expect(duplicateCharges(input({ transactions }))).toEqual([])
    }
  })

  it('só olha os últimos 7 dias, mas o par pode começar antes', () => {
    const old = [
      tx('2026-11-20', -1000, null, { description: 'Loja' }),
      tx('2026-11-21', -1000, null, { description: 'Loja' }),
    ]
    expect(duplicateCharges(input({ transactions: old }))).toEqual([])
    const edge = [
      tx('2026-12-01', -1000, null, { description: 'Loja' }),
      tx('2026-12-03', -1000, null, { description: 'Loja' }),
    ]
    expect(duplicateCharges(input({ transactions: edge }))).toHaveLength(1)
  })

  it('três ou mais iguais em poucos dias é hábito ou lote, não cobrança repetida', () => {
    const coffee = ['2026-12-07', '2026-12-08', '2026-12-09'].map((d) =>
      tx(d, -800, null, { description: 'Café da esquina' }),
    )
    expect(duplicateCharges(input({ transactions: coffee }))).toEqual([])
    const bulk = Array.from({ length: 50 }, (_, i) =>
      tx('2026-12-08', -100, null, { description: `Gasto ${String(i)}` }),
    )
    expect(duplicateCharges(input({ transactions: bulk }))).toEqual([])
  })

  it('compra que se repete no mês (dia sim, dia não) é hábito', () => {
    const habit = ['2026-11-20', '2026-11-24', '2026-11-28', '2026-12-06', '2026-12-08'].map((d) =>
      tx(d, -1500, null, { description: 'Padaria Sol' }),
    )
    expect(duplicateCharges(input({ transactions: habit }))).toEqual([])
  })

  it('a assinatura mensal cobrada duas vezes continua sendo pega', () => {
    const monthly = ['2026-11-08', '2026-12-08', '2026-12-09'].map((d) =>
      tx(d, -5590, null, { description: 'Netflix' }),
    )
    expect(duplicateCharges(input({ transactions: monthly }))).toHaveLength(1)
  })
})

describe('Onça: gasto fora do padrão', () => {
  const history = ['2026-09-05', '2026-10-05', '2026-11-05', '2026-11-20'].map((d) =>
    tx(d, -10000, 'mercado'),
  )
  const run = (extra: Parameters<typeof input>[0]) => {
    const i = input(extra)
    return unusualSpends(i, monitorContext(i))
  }

  it('avisa num gasto maior que o dobro da média por lançamento', () => {
    const big = tx('2026-12-08', -25000, 'mercado')
    expect(run({ transactions: [...history, big] })).toEqual([
      {
        dedupeKey: `unusual:${big.id}`,
        payload: {
          type: 'unusual_spend',
          transactionId: big.id,
          categoryId: id('mercado'),
          occurredOn: '2026-12-08',
          amountCents: 25000,
          typicalCents: 10000,
        },
      },
    ])
  })

  it('o dobro exato não avisa', () => {
    expect(run({ transactions: [...history, tx('2026-12-08', -20000, 'mercado')] })).toEqual([])
  })

  it('sem histórico suficiente fica quieta', () => {
    const short = history.slice(1)
    expect(run({ transactions: [...short, tx('2026-12-08', -90000, 'mercado')] })).toEqual([])
  })

  it('diferença pequena (menos de R$ 30) não vale aviso', () => {
    const cheap = ['2026-09-05', '2026-10-05', '2026-11-05', '2026-11-06'].map((d) =>
      tx(d, -1000, 'lazer'),
    )
    expect(run({ transactions: [...cheap, tx('2026-12-08', -3900, 'lazer')] })).toEqual([])
  })

  it('a parte que alguém vai devolver não conta', () => {
    const shared = tx('2026-12-08', -25000, 'mercado')
    const reimbursements = [
      { expenseTransactionId: shared.id, amountCents: 10000, settledTransactionId: null },
    ]
    expect(run({ transactions: [...history, shared], reimbursements })).toEqual([])
  })

  it('gasto mais antigo que 7 dias não acorda', () => {
    expect(run({ transactions: [...history, tx('2026-12-02', -90000, 'mercado')] })).toEqual([])
  })

  it('no começo do mês, o gasto do mês anterior não entra na própria média', () => {
    const past = ['2026-10-05', '2026-11-05', '2026-11-20', '2026-12-05'].map((d) =>
      tx(d, -10000, 'mercado'),
    )
    // Com ele na média, ela iria a R$ 130 e R$ 250 não passaria do dobro.
    const big = tx('2026-12-30', -25000, 'mercado')
    const found = run({ now: { date: '2027-01-03', time: '12:00' }, transactions: [...past, big] })
    expect(found.map((f) => f.payload.typicalCents)).toEqual([10000])
  })
})

describe('Jabuti: teto do orçamento', () => {
  const budgets = [{ categoryId: id('delivery'), month: '2026-10', plannedCents: 100000 }]
  const run = (cents: number, category = 'delivery') => {
    const i = input({ budgets, transactions: [tx('2026-12-05', -cents, category)] })
    return budgetThresholds(i, monitorContext(i)).map((f) => f.dedupeKey)
  }

  it('avisa em 80%, conta a subcategoria e não avisa em 79,9%', () => {
    expect(run(80000)).toEqual([`budget:${id('delivery')}:2026-12:80`])
    expect(run(80000, 'ifood')).toEqual([`budget:${id('delivery')}:2026-12:80`])
    expect(run(79999)).toEqual([])
  })

  it('quem passou do teto recebe só o aviso de 100%', () => {
    expect(run(120000)).toEqual([`budget:${id('delivery')}:2026-12:100`])
  })
})

describe('Arara: a quinzena', () => {
  const past = ['2026-09', '2026-10', '2026-11'].flatMap((m) => [
    tx(`${m}-05`, -10000, 'delivery'),
    tx(`${m}-05`, -10000, 'mercado'),
    tx(`${m}-20`, -90000, 'delivery'),
  ])
  const run = (date: string, current: ReturnType<typeof tx>[], firstActivity = '2026-01-01') => {
    const i = input({
      now: { date, time: '12:00' },
      transactions: [...past, ...current],
      firstActivity,
    })
    return trends(i, monitorContext(i), rule('trends'))
  }

  it('no dia 16, cita quem acelerou nos dias 1 a 15 (subcategoria soma na de cima)', () => {
    const current = [
      tx('2026-12-05', -12000, 'ifood'),
      tx('2026-12-06', -8000, 'delivery'),
      tx('2026-12-05', -11000, 'mercado'),
      tx('2026-12-16', -99000, 'lazer'),
    ]
    expect(run('2026-12-16', current)).toEqual([
      {
        dedupeKey: 'trends:2026-12',
        payload: {
          type: 'trends',
          month: '2026-12',
          untilDay: 15,
          items: [{ categoryId: id('delivery'), currentCents: 20000, averageCents: 10000 }],
        },
      },
    ])
  })

  it('fica quieta antes do dia 16, sem histórico ou sem aceleração', () => {
    const current = [tx('2026-12-05', -30000, 'delivery')]
    expect(run('2026-12-15', current)).toEqual([])
    expect(run('2026-12-16', current, '2026-12-01')).toEqual([])
    expect(run('2026-12-16', [tx('2026-12-05', -12000, 'delivery')])).toEqual([])
  })
})

describe('Pirarucu: fechamento do mês', () => {
  const past = ['2026-08', '2026-09', '2026-10'].flatMap((m) => [
    tx(`${m}-05`, -100000, 'mercado'),
    tx(`${m}-06`, -20000, 'lazer'),
  ])
  const november = [
    tx('2026-11-05', -130000, 'mercado'),
    tx('2026-11-06', -10000, 'lazer'),
    tx('2026-11-07', 500000, 'salario'),
  ]
  const budgets = [{ categoryId: id('mercado'), month: '2026-08', plannedCents: 120000 }]
  const run = (time: string, firstActivity = '2026-08-01', dayOfMonth: number | null = null) => {
    const i = input({
      now: { date: '2026-12-01', time },
      transactions: [...past, ...november],
      budgets,
      firstActivity,
    })
    return monthlyClose(i, monitorContext(i), rule('monthly_close', { dayOfMonth }))
  }

  it('fecha o mês anterior com média, quem subiu, quem caiu, tetos e a média do próximo', () => {
    expect(run('09:30')).toEqual([
      {
        dedupeKey: 'close:2026-11',
        payload: {
          type: 'monthly_close',
          month: '2026-11',
          spentCents: 140000,
          incomeCents: 500000,
          averageSpentCents: 120000,
          up: [{ categoryId: id('mercado'), currentCents: 130000, averageCents: 100000 }],
          down: [{ categoryId: id('lazer'), currentCents: 10000, averageCents: 20000 }],
          overBudget: [{ categoryId: id('mercado'), plannedCents: 120000, spentCents: 130000 }],
          // (120.000 + 120.000 + 140.000) / 3, arredondado.
          nextMonthEstimateCents: 126667,
        },
      },
    ])
  })

  it('espera a hora e o dia da regra', () => {
    expect(run('08:59')).toEqual([])
    expect(run('09:30', '2026-08-01', 5)).toEqual([])
  })

  it('sem histórico, fecha sem comparar; sem nada no mês fechado, fica quieto', () => {
    const [finding] = run('09:30', '2026-11-01')
    expect(finding?.payload).toMatchObject({
      averageSpentCents: null,
      up: [],
      down: [],
      nextMonthEstimateCents: 140000,
    })
    expect(run('09:30', '2026-12-01')).toEqual([])
  })
})

describe('runMonitors', () => {
  it('roda só as regras recebidas e dá a mesma chave em toda rodada', () => {
    const transactions = [
      tx('2026-12-08', -5590, null, { description: 'Netflix' }),
      tx('2026-12-09', -5590, null, { description: 'Netflix' }),
    ]
    const rules = [rule('duplicate_charge'), rule('unusual_spend')]
    const first = runMonitors(input({ transactions, rules }))
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({
      ruleId: id('regra-duplicate_charge'),
      monitorKey: 'duplicate_charge',
    })
    expect(runMonitors(input({ transactions, rules }))).toEqual(first)
    expect(runMonitors(input({ transactions, rules: [rule('unusual_spend')] }))).toEqual([])
  })
})
