/** QA do APK, segundo reteste: conta que varia, avisos com caixa mista e CSV. Tudo inventado. */
import { fitImport, parseBankNotice, prepareImport, type Bill } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { loadBills } from '../bills/session/loadBills.ts'
import { loadToday } from '../daily/loadToday.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

const TODAY = '2026-12-05'
const luz: Bill = {
  id: 'luz',
  name: 'Luz',
  amountCents: 15_000,
  varies: true,
  cadence: 'monthly',
  firstDueOn: '2026-12-20',
  endsOn: null,
  categoryId: null,
  accountId: null,
  seriesKey: null,
}
function book(cents: number[], name = 'EQUATORIAL PARA') {
  const g = new FakeLedgerGateway()
  const bank = g.addAccount({ name: 'Banco', openingBalanceCents: 500_000 })
  cents.forEach((c, i) =>
    g.addTransaction({
      accountId: bank.id,
      amountCents: -c,
      occurredOn: `2026-${String(12 - cents.length + i).padStart(2, '0')}-20`,
      description: name,
      source: 'import',
      bankDescription: name,
    }),
  )
  g.billBook.available = true
  return g
}
const outOf = async (g: FakeLedgerGateway) => {
  const t = await loadToday(g, { accounts: g.accounts, today: TODAY })
  if (!t.ok || t.value.free === null) throw new Error('sem dados')
  return t.value.free.trail
    .flatMap((d) => d.items)
    .filter((i) => i.amountCents < 0)
    .map((i) => `${i.label}:${String(i.amountCents)}`)
}
const ask = async (g: FakeLedgerGateway) => {
  const b = await loadBills(g, { today: TODAY, from: TODAY, to: '2026-12-31' })
  return b.ok ? b.value.questions.length : -1
}

describe('QA: conta de valor variável com outro nome no extrato', () => {
  it('W2 luz que varia: conta uma vez só, ou o app pergunta', async () => {
    const g = book([14_000, 15_500, 14_800, 16_000])
    g.billBook.bills = [luz]
    const out = await outOf(g)
    expect({ vezes: out.length, pergunta: (await ask(g)) > 0, out }).not.toMatchObject({
      vezes: 2,
      pergunta: false,
    })
  })
  it('W2b valor fixo que mudou de preço: também pergunta', async () => {
    const g = book([10_000, 10_000, 10_000, 11_000])
    g.billBook.bills = [{ ...luz, name: 'Internet', varies: false, amountCents: 11_000 }]
    const out = await outOf(g)
    expect({ vezes: out.length, pergunta: (await ask(g)) > 0, out }).not.toMatchObject({
      vezes: 2,
      pergunta: false,
    })
  })
  it('W2 "São duas" vale para a conta que varia, e a resposta "É a mesma" conta uma vez', async () => {
    const g = book([14_000, 15_500, 14_800, 16_000])
    g.billBook.bills = [luz]
    const b = await loadBills(g, { today: TODAY, from: TODAY, to: '2026-12-31' })
    const q = b.ok ? b.value.questions[0] : undefined
    if (q === undefined) throw new Error('não perguntou')
    await g.saveBill({ ...q.bill, otherSeries: [q.hash] })
    expect(await ask(g)).toBe(0)
    await g.saveBill({ ...q.bill, otherSeries: [], seriesKey: q.hash })
    expect(await outOf(g)).toHaveLength(1)
  })
  it('W2 mercado de toda semana em valor parecido não vira pergunta', async () => {
    const g = book([14_000, 15_500, 14_800, 16_000], 'MERCADO IGARAPE')
    const [bank] = g.accounts
    if (bank === undefined) throw new Error('sem conta')
    g.addTransaction({
      accountId: bank.id,
      amountCents: -3_000,
      occurredOn: '2026-11-07',
      description: 'MERCADO IGARAPE',
    })
    g.billBook.bills = [luz]
    expect(await ask(g)).toBe(0)
  })
  it('W3 responder "É a mesma" faz a conta sair uma vez só', async () => {
    const g = book([11_000, 11_000, 11_000, 11_000])
    g.billBook.bills = [{ ...luz, name: 'Internet', varies: false, amountCents: 11_000 }]
    expect(await outOf(g)).toHaveLength(2)
    const b = await loadBills(g, { today: TODAY, from: TODAY, to: '2026-12-31' })
    const q = b.ok ? b.value.questions[0] : undefined
    if (q === undefined) throw new Error('não perguntou')
    await g.saveBill({ ...q.bill, seriesKey: q.hash })
    expect(await outOf(g)).toHaveLength(1)
  })
  it('W3b "São duas" não pergunta de novo', async () => {
    const g = book([11_000, 11_000, 11_000, 11_000])
    g.billBook.bills = [{ ...luz, name: 'Internet', varies: false, amountCents: 11_000 }]
    const b = await loadBills(g, { today: TODAY, from: TODAY, to: '2026-12-31' })
    const q = b.ok ? b.value.questions[0] : undefined
    if (q === undefined) throw new Error('não perguntou')
    await g.saveBill({ ...q.bill, otherSeries: [q.hash] })
    expect(await ask(g)).toBe(0)
    expect(await outOf(g)).toHaveLength(2)
  })
})

describe('QA: aviso recusado com caixa mista', () => {
  it.each([
    ['Banco', 'Compra de R$ 50,00 em PADARIA SOL NEGADA'],
    ['Banco', 'Compra NEGADA de R$ 50,00 em PADARIA SOL'],
    ['Banco', 'Compra de R$ 50,00 em Padaria Sol Negada'],
    ['Banco', 'Compra no valor de R$ 50,00 em PADARIA SOL Não Autorizada'],
    ['Compra Negada', 'Compra de R$ 50,00 em PADARIA SOL'],
    ['Banco', 'Sua compra em PADARIA SOL de R$ 50,00 foi Recusada'],
    ['Banco', 'Transação NÃO AUTORIZADA: R$ 50,00 em PADARIA SOL'],
    ['Banco', 'Pix de R$ 50,00 para Bia Souza Não Realizado'],
    ['Banco', 'Pix de R$ 50,00 para Bia Souza foi agendado para amanhã'],
    ['Banco', 'Compra de R$ 50,00 em PADARIA SOL - NEGADA'],
    ['Banco', 'Compra de R$ 50,00 em PADARIA SOL (cancelada)'],
    ['Banco', 'Para sua segurança, a compra de R$ 50,00 em PADARIA SOL foi negada'],
    ['Banco', 'Atenção! Se foi você, tente de novo: compra de R$ 50,00 em PADARIA SOL negada'],
  ])('W4 %s: %s', (title, text) => {
    expect(parseBankNotice(title, text)).toBeNull()
  })
})

const platform = { decode: (b: Uint8Array) => new TextDecoder().decode(b) } as never
const read = (text: string, isPurchase: boolean | null = null) => {
  const p = prepareImport(new TextEncoder().encode(text), platform)
  if (!p.ok) return p.error
  const f = fitImport(p.value, true, isPurchase)
  return f.ok
    ? { cents: f.prepared.rows.map((r) => r.amountCents), ask: f.ask?.description ?? null }
    : f.needs
}
describe('QA: fatura em CSV sem sinal declarado', () => {
  const mixed = 'Data;Estabelecimento;Valor\n01/12/2026;Mercado;50,00\n02/12/2026;Loja X;-20,00\n'
  it('W5 misturado pergunta, e a resposta muda o arquivo inteiro', () => {
    expect(read(mixed)).toMatchObject({ ask: 'Mercado' })
    expect(read(mixed, true)).toMatchObject({ cents: [-5000, 2000] })
    expect(read(mixed, false)).toMatchObject({ cents: [5000, -2000] })
  })
  it('W5b com pagamento, não pergunta', () => {
    expect(
      read(
        'Data;Estabelecimento;Valor\n01/12/2026;Mercado;50,00\n02/12/2026;PAGAMENTO EFETUADO;-20,00\n',
      ),
    ).toEqual({ cents: [-5000, 2000], ask: null })
  })
  it('W5c estorno e pagamento em sentidos opostos perguntam', () => {
    expect(
      read(
        'Data;Estabelecimento;Valor\n01/12/2026;Mercado;50,00\n02/12/2026;PAGAMENTO EFETUADO;-20,00\n03/12/2026;Estorno loja;5,00\n',
      ),
    ).toMatchObject({ ask: 'Mercado' })
  })
})
