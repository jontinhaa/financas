import { describe, expect, it } from 'vitest'

import {
  feeKind,
  feeRefundKind,
  lostMoney,
  parseMonthlyRateBp,
  payoffOptions,
  payoffPlan,
} from './fees.ts'

describe('feeKind', () => {
  it('reconhece as descrições de dinheiro perdido', () => {
    expect(feeKind('IOF COMPRA INTERNACIONAL')).toBe('iof')
    expect(feeKind('Iof s/ operacao')).toBe('iof')
    expect(feeKind('JUROS ROTATIVO')).toBe('interest')
    expect(feeKind('Juros cheque especial')).toBe('interest')
    expect(feeKind('MULTA ATRASO')).toBe('fine')
    expect(feeKind('TAR PACOTE SERVICOS')).toBe('fee')
    expect(feeKind('Tarifa mensalidade pacote')).toBe('fee')
    expect(feeKind('ANUIDADE DIFERENCIADA 03/12')).toBe('annual_fee')
    expect(feeKind('ENCARGOS LIMITE DA CONTA')).toBe('charges')
    expect(feeKind('CESTA SERVICOS')).toBe('fee')
    expect(feeKind('TAXA MANUTENCAO CONTA')).toBe('fee')
    expect(feeKind('Deb Pacote Servicos')).toBe('fee')
  })

  it('não pega descrição comum que só parece', () => {
    expect(feeKind('Padaria Tarifa Zero')).toBeNull()
    expect(feeKind('Mercado Multa Supermercados')).toBeNull()
    expect(feeKind('Netflix')).toBeNull()
    expect(feeKind('Cesta básica')).toBeNull()
    expect(feeKind('Taxa de entrega')).toBeNull()
    expect(feeKind('Taxa condominio')).toBeNull()
    expect(feeKind('Pacote internet')).toBeNull()
    expect(feeKind('Mora Restaurante')).toBeNull()
    expect(feeKind('Estorno de tarifa')).toBeNull()
    expect(feeKind('')).toBeNull()
  })
})

describe('feeRefundKind', () => {
  it('acha o tipo do estorno', () => {
    expect(feeRefundKind('Estorno de tarifa')).toBe('fee')
    expect(feeRefundKind('DEVOLUCAO ANUIDADE')).toBe('annual_fee')
    expect(feeRefundKind('Estorno compra loja')).toBeNull()
    expect(feeRefundKind('Tarifa pacote')).toBeNull()
  })
})

describe('lostMoney', () => {
  const row = (id: string, occurredOn: string, amountCents: number, description: string) => ({
    id,
    occurredOn,
    amountCents,
    description,
    transferId: null,
  })

  it('soma por tipo no ano e no mês, só saídas', () => {
    const result = lostMoney(
      [
        row('a', '2026-01-10', -1290, 'TAR PACOTE SERVICOS'),
        row('b', '2026-12-10', -1290, 'TAR PACOTE SERVICOS'),
        row('c', '2026-12-05', -4800, 'ANUIDADE'),
        row('d', '2026-12-06', -350, 'IOF COMPRA INTERNACIONAL'),
        row('e', '2026-12-07', 1290, 'ESTORNO TARIFA'),
        row('f', '2026-12-08', -5000, 'Mercado'),
        row('g', '2025-12-10', -1290, 'TAR PACOTE SERVICOS'),
      ],
      { year: '2026', month: '2026-12' },
    )
    // O estorno de R$ 12,90 desconta uma das tarifas.
    expect(result.yearCents).toBe(1290 + 1290 + 4800 + 350 - 1290)
    expect(result.monthCents).toBe(1290 + 4800 + 350 - 1290)
    expect(result.byKind).toEqual([
      { kind: 'annual_fee', cents: 4800, count: 1 },
      { kind: 'fee', cents: 1290, count: 2 },
      { kind: 'iof', cents: 350, count: 1 },
    ])
    expect(result.biggest?.id).toBe('c')
  })

  it('tira o estorno do mesmo tipo, sem ficar negativo', () => {
    const result = lostMoney(
      [
        row('a', '2026-12-01', -24000, 'ANUIDADE CARTAO'),
        row('b', '2026-12-03', 24000, 'ESTORNO ANUIDADE'),
        row('c', '2026-12-02', -1290, 'TARIFA PACOTE'),
        row('d', '2026-12-04', 5000, 'ESTORNO DE TARIFA'),
        row('e', '2026-12-05', -800, 'JUROS ROTATIVO'),
      ],
      { year: '2026', month: '2026-12' },
    )
    expect(result.yearCents).toBe(800)
    expect(result.monthCents).toBe(800)
    expect(result.byKind).toEqual([{ kind: 'interest', cents: 800, count: 1 }])
  })
  it('sem nada perdido, tudo zero', () => {
    const result = lostMoney([], { year: '2026', month: '2026-12' })
    expect(result).toEqual({ yearCents: 0, monthCents: 0, byKind: [], biggest: null })
  })
})

describe('parseMonthlyRateBp', () => {
  it('lê a taxa em pontos-base, sem float', () => {
    expect(parseMonthlyRateBp('12,99')).toBe(1299)
    expect(parseMonthlyRateBp('12.9')).toBe(1290)
    expect(parseMonthlyRateBp(' 12 ')).toBe(1200)
    expect(parseMonthlyRateBp('0,5')).toBe(50)
    expect(parseMonthlyRateBp('100')).toBe(10000)
    expect(parseMonthlyRateBp('100,01')).toBeNull()
    expect(parseMonthlyRateBp('0')).toBeNull()
    expect(parseMonthlyRateBp('12,999')).toBeNull()
    expect(parseMonthlyRateBp('doze')).toBeNull()
  })
})

describe('payoffPlan', () => {
  it('diz os juros do primeiro mês, o piso da parcela', () => {
    const plan = payoffPlan(
      [
        { id: 'cartao', balanceCents: 100000, monthlyRateBp: 1200 },
        { id: 'emprestimo', balanceCents: 50000, monthlyRateBp: 300 },
      ],
      { monthlyPaymentCents: 10000 },
    )
    expect(plan.feasible).toBe(false)
    expect(plan.firstMonthInterestCents).toBe(12000 + 1500)
  })

  it('paga a mais cara primeiro e diz em quantos meses acaba', () => {
    const plan = payoffPlan(
      [
        { id: 'cartao', balanceCents: 200000, monthlyRateBp: 1200 },
        { id: 'emprestimo', balanceCents: 100000, monthlyRateBp: 300 },
      ],
      { monthlyPaymentCents: 80000 },
    )
    expect(plan.order).toEqual(['cartao', 'emprestimo'])
    expect(plan.feasible).toBe(true)
    expect(plan.months).toBeGreaterThan(3)
    expect(plan.months).toBeLessThan(6)
    expect(plan.interestCents).toBeGreaterThan(0)
    expect(Number.isInteger(plan.interestCents)).toBe(true)
  })

  it('se o pagamento não cobre os juros, não acaba', () => {
    const plan = payoffPlan([{ id: 'x', balanceCents: 1000000, monthlyRateBp: 1500 }], {
      monthlyPaymentCents: 10000,
    })
    expect(plan.feasible).toBe(false)
    expect(plan.months).toBeNull()
    expect(plan.reason).toBe('interest')
  })

  it('se levaria mais de 50 anos, avisa que é longo demais', () => {
    const plan = payoffPlan([{ id: 'x', balanceCents: 1000000, monthlyRateBp: 100 }], {
      monthlyPaymentCents: 10020,
    })
    expect(plan.feasible).toBe(false)
    expect(plan.reason).toBe('too_long')
  })

  it('sem dívida, zero meses', () => {
    expect(payoffPlan([], { monthlyPaymentCents: 10000 })).toEqual({
      order: [],
      feasible: true,
      months: 0,
      interestCents: 0,
      firstMonthInterestCents: 0,
      reason: null,
    })
  })
})

describe('payoffOptions', () => {
  const cheap = { id: '0', balanceCents: 100000, monthlyRateBp: 300 }
  const dear = { id: '1', balanceCents: 250000, monthlyRateBp: 1000 }
  const debts = [cheap, dear]
  const pay = { monthlyPaymentCents: 50000, savingsCents: 0 }

  it('compara pagar mais por mês com o plano de partida', () => {
    const base = payoffPlan(debts, pay)
    const [more, ...rest] = payoffOptions(debts, pay)
    expect(rest).toEqual([])
    expect(more).toMatchObject({ kind: 'more', cents: 75000 })
    expect(more?.interestCents).toBe(
      payoffPlan(debts, { monthlyPaymentCents: 75000 }).interestCents,
    )
    expect((more?.interestCents ?? 0) + (more?.savedCents ?? 0)).toBe(base.interestCents)
  })

  it('o guardado abate a de juros mais altos, e nunca usa mais do que a dívida', () => {
    const some = payoffOptions(debts, { ...pay, savingsCents: 50000 }).find(
      (o) => o.kind === 'savings',
    )
    expect(some?.cents).toBe(50000)
    expect(some?.interestCents).toBe(
      payoffPlan([cheap, { ...dear, balanceCents: 200000 }], pay).interestCents,
    )
    const all = payoffOptions(debts, { ...pay, savingsCents: 9_000_000 }).find(
      (o) => o.kind === 'savings',
    )
    expect(all).toMatchObject({ cents: 350000, months: 0, interestCents: 0 })
  })

  it('dívida que não acaba não tem comparação', () => {
    expect(payoffOptions(debts, { monthlyPaymentCents: 1000, savingsCents: 0 })).toEqual([])
  })
})
