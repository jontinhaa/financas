/** QA do APK, reteste da leva de correções: o que o conserto pode ter quebrado. Tudo inventado. */
import {
  billDues,
  fitImport,
  guessBillSeries,
  parseBankNotice,
  parseEntryPhrase,
  prepareImport,
  waitingNotices,
  type Bill,
  type BillCharge,
} from '@financas/core'
import { describe, expect, it } from 'vitest'

import { loadToday } from '../daily/loadToday.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

const bill = (over: Partial<Bill>): Bill => ({
  id: 'b1',
  name: 'Academia',
  amountCents: 10_000,
  varies: false,
  cadence: 'monthly',
  firstDueOn: '2026-12-10',
  endsOn: null,
  accountId: null,
  categoryId: null,
  seriesKey: null,
  ...over,
})
const charge = (
  id: string,
  occurredOn: string,
  nameKey: string,
  amountCents = 10_000,
): BillCharge => ({
  id,
  occurredOn,
  amountCents,
  seriesKey: null,
  nameKey,
  accountId: 'c',
})
const dues = (bills: Bill[], charges: BillCharge[], from = '2026-12-01', to = '2026-12-31') =>
  billDues({ bills, payments: [], charges, today: '2026-12-15', from, to })

describe('QA: conta e cobrança que só se parecem', () => {
  it('N1 conta nova não vira paga por uma assinatura de outro nome, com o mesmo valor', () => {
    const video = ['2026-10-10', '2026-11-10', '2026-12-10'].map((d, i) =>
      charge(String(i), d, 'video premium'),
    )
    expect(dues([bill({})], video)[0]?.state).not.toBe('paid')
  })
  it('N2 diarista toda semana, mesmo valor, não paga a academia', () => {
    const weekly = [
      '2026-11-05',
      '2026-11-12',
      '2026-11-19',
      '2026-11-26',
      '2026-12-03',
      '2026-12-10',
    ].map((d, i) => charge(String(i), d, 'pix maria'))
    expect(dues([bill({})], weekly)[0]?.state).not.toBe('paid')
  })
  it('N3 duas contas cadastradas de mesmo valor e dia: uma cobrança paga uma só', () => {
    const net = ['2026-10-10', '2026-11-10', '2026-12-10'].map((d, i) =>
      charge(String(i), d, 'operadora'),
    )
    const all = dues([bill({}), bill({ id: 'b2', name: 'Internet' })], net)
    expect(all.filter((d) => d.state === 'paid').length).toBeLessThanOrEqual(1)
  })
  it('N4 a conta com nome no extrato usa o nome dela, não o palpite', () => {
    const rows = [
      charge('1', '2026-10-10', 'video premium'),
      charge('2', '2026-11-10', 'video premium'),
      charge('3', '2026-12-10', 'video premium'),
      charge('4', '2026-12-11', 'academia'),
    ]
    expect(dues([bill({})], rows)[0]?.charge?.id).toBe('4')
  })
  it('N5 com dois nomes possíveis, não escolhe', () => {
    const rows = ['2026-10-10', '2026-11-10'].flatMap((d, i) => [
      charge(`a${String(i)}`, d, 'x'),
      charge(`b${String(i)}`, d, 'y'),
    ])
    expect(guessBillSeries([bill({})], rows).size).toBe(0)
  })
})

const platform = { decode: (b: Uint8Array) => new TextDecoder().decode(b) } as never
const read = (text: string, isCard: boolean) => {
  const p = prepareImport(new TextEncoder().encode(text), platform)
  if (!p.ok) return p.error
  const f = fitImport(p.value, isCard)
  return f.ok ? f.prepared.rows.map((r) => r.amountCents) : f.needs
}

describe('QA: fatura em CSV', () => {
  it('O1 Nubank: compra é gasto e pagamento é entrada', () => {
    expect(
      read(
        'date,title,amount\n2026-12-01,Mercado,50.00\n2026-12-02,Uber,20.5\n2026-12-03,Pagamento recebido,-300.00\n',
        true,
      ),
    ).toEqual([-5000, -2050, 30_000])
  })
  it('O2 Nubank com uma compra e um pagamento: a compra continua gasto', () => {
    expect(
      read(
        'date,title,amount\n2026-12-01,Mercado,50.00\n2026-12-03,Pagamento recebido,-300.00\n',
        true,
      ),
    ).toEqual([-5000, 30_000])
  })
  it('O3 Nubank com mais estorno que compra: a compra continua gasto', () => {
    expect(
      read(
        'date,title,amount\n2026-12-01,Mercado,50.00\n2026-12-03,Pagamento recebido,-300.00\n2026-12-04,Estorno de Loja,-20.00\n',
        true,
      ),
    ).toEqual([-5000, 30_000, 2000])
  })
  it('O4 fatura do Nubank em conta comum é recusada', () => {
    expect(read('date,title,amount\n2026-12-01,Mercado,50.00\n', false)).toBe('credit_card')
  })
  it('O5 milhar e decimal nos dois jeitos', () => {
    expect(
      read('Data;Estabelecimento;Valor\n01/12/2026;TV;1.234,50\n02/12/2026;Pão;5,00\n', true),
    ).toEqual([-123_450, -500])
    expect(read('date,title,amount\n2026-12-01,TV,1234.50\n2026-12-02,Bis,5\n', true)).toEqual([
      -123_450, -500,
    ])
  })
  it('O6 crédito e débito separados', () => {
    expect(
      read(
        'Data;Descrição;Crédito;Débito\n01/12/2026;Mercado;;50,00\n02/12/2026;Pix;20,00;\n03/12/2026;Luz;0,00;-30,00\n',
        false,
      ),
    ).toEqual([-5000, 2000, -3000])
  })
})

describe('QA: avisos de banco', () => {
  it.each([
    [
      'Compra aprovada',
      'Compra de R$ 50,00 APROVADA em PADARIA SOL para o cartão final 1234',
      5000,
      undefined,
    ],
    [
      'Compra aprovada',
      'Compra de R$ 300,00 em 3x aprovada em LOJA X. Limite disponível R$ 900,00',
      30_000,
      3,
    ],
    ['Compra parcelada', 'Compra em 3x de R$ 100,00 aprovada em LOJA X', 30_000, 3],
    ['Compra parcelada', 'Compra parcelada 3x R$ 100,00 em LOJA X', 30_000, 3],
    ['Compra parcelada', 'Compra de R$ 300,00 em 3x de R$ 100,00 em LOJA X', 30_000, 3],
    ['Compra aprovada', 'Compra de R$ 80,00 aprovada em SUSPENSAO CAR', 8000, undefined],
    ['Compra aprovada', 'Compra de R$ 80,00 em TV PROGRAMADORA aprovada', 8000, undefined],
    [
      'Compra aprovada',
      'Compra de R$ 80,00 aprovada em POSTO SHELL. Não reconhece? A compra pode ser cancelada pelo app.',
      8000,
      undefined,
    ],
    [
      'Compra aprovada',
      'Compra de R$ 80,00 aprovada em POSTO SHELL. Se não foi você, bloqueie o cartão',
      8000,
      undefined,
    ],
    ['Pix enviado', 'Você enviou um Pix de R$ 25,00 para Bia Souza', 2500, undefined],
  ])('P1 %s: %s', (title, text, cents, installments) => {
    const got = parseBankNotice(title, text)
    expect(got?.cents).toBe(cents)
    expect(got?.installments).toBe(installments)
    expect(got?.kind).toBe('expense')
  })
  it.each([
    'Compra de R$ 50,00 negada em PADARIA',
    'Sua compra de R$ 50,00 em PADARIA não foi autorizada',
    'Compra de R$ 50,00 não aprovada',
    'Compra de R$ 50,00 em PADARIA foi estornada',
    'Sua fatura de R$ 500,00 vence amanhã',
    'Pix agendado de R$ 20,00 para Bia',
    'Cobrança de R$ 30,00: Bia pediu um pagamento',
    'Transação de R$ 50,00 recusada por limite',
    'Compra de R$ 40,00 foi desfeita',
    'Compra de R$ 40,00 não concluída',
  ])('P2 não vira gasto: %s', (text) => {
    expect(parseBankNotice('Banco', text)).toBeNull()
  })
  it('P3 compra parcelada lançada pela parcela dá baixa no aviso do total', () => {
    const n = { kind: 'expense' as const, cents: 10_000, on: '2026-12-10', installments: 3 }
    expect(waitingNotices([n], [{ amountCents: -3334, occurredOn: '2026-12-10' }])).toHaveLength(0)
  })
  it('P4 um lançamento só não dá baixa em dois avisos de dias vizinhos', () => {
    const n = (on: string) => ({ kind: 'expense' as const, cents: 500, on })
    expect(
      waitingNotices(
        [n('2026-12-10'), n('2026-12-11')],
        [{ amountCents: -500, occurredOn: '2026-12-11' }],
      ),
    ).toEqual([n('2026-12-10')])
  })
})

const ctx = {
  today: '2026-12-15',
  accounts: [
    { id: 'b', name: 'Banco', kind: 'checking' },
    { id: 'p', name: 'Reserva', kind: 'savings' },
    { id: 'k', name: 'Roxinho', kind: 'credit_card' },
  ],
  categories: [],
  rules: [],
  fallbackAccountId: 'b',
} as unknown as Parameters<typeof parseEntryPhrase>[1]
describe('QA: frases depois do conserto', () => {
  it.each([
    ['cartão de natal 20', -2000],
    ['devolvi 40 pra bia', -4000],
    ['a loja devolveu 40', 4000],
    ['bia me devolveu 40', 4000],
    ['paguei 50 pra bia que me pagou o almoço', -5000],
    ['comprei cartão presente 50', -5000],
    ['minha mãe me deu 100', 10_000],
    ['paguei 30 no cartão', -3000],
  ])('Q1 %s', (text, cents) => {
    const got = parseEntryPhrase(text, ctx)
    expect(got, JSON.stringify(got)).toMatchObject({ ok: true })
    expect(JSON.stringify(got)).toContain(`"amountCents":${String(cents)}`)
  })
})

describe('QA: conta nova no livre por dia', () => {
  const lowest = async (withBill: boolean) => {
    const g = new FakeLedgerGateway()
    const bank = g.addAccount({ name: 'Banco', openingBalanceCents: 100_000 })
    for (const occurredOn of ['2026-09-10', '2026-10-10', '2026-11-10', '2026-12-10'])
      g.addTransaction({
        accountId: bank.id,
        amountCents: -10_000,
        occurredOn,
        description: 'VIDEO PREMIUM',
      })
    g.billBook.available = true
    if (withBill) g.billBook.bills = [bill({ firstDueOn: '2027-01-10' })]
    const t = await loadToday(g, { accounts: g.accounts, today: '2026-12-20' })
    if (!t.ok || t.value.free === null) throw new Error('sem dados')
    return Math.min(...t.value.free.trail.map((d) => d.cents))
  }
  it('N6 cadastrar a academia tira mais 100 da previsão, além da assinatura de 100', async () => {
    expect((await lowest(false)) - (await lowest(true))).toBe(10_000)
  })
})
