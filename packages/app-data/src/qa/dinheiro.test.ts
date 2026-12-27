/** QA do APK: números recalculados por outro caminho. Tudo inventado. */
import { parseBankNotice, parseEntryPhrase, waitingNotices } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { loadBills } from '../bills/session/loadBills.ts'
import { loadToday } from '../daily/loadToday.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

const TODAY = '2026-12-10'

function book() {
  const g = new FakeLedgerGateway()
  const bank = g.addAccount({ name: 'Banco', kind: 'checking', openingBalanceCents: 200_000 })
  const saving = g.addAccount({ name: 'Poupança', kind: 'savings', openingBalanceCents: 0 })
  const card = g.addAccount({
    name: 'Cartão',
    kind: 'credit_card',
    card: { closingDay: 3, dueDay: 15, limitCents: 500_000 },
  })
  return { g, bank, saving, card }
}
const freeOf = async (g: FakeLedgerGateway) => {
  const r = await loadToday(g, { accounts: g.accounts, today: TODAY })
  if (!r.ok || r.value.free === null) throw new Error('sem conta')
  return r.value.free
}

describe('QA: livre por dia', () => {
  it('B10 guardar na poupança em data futura diminui o livre da conta do dia a dia', async () => {
    const { g, bank, saving } = book()
    await g.createTransfer({
      fromAccountId: bank.id,
      toAccountId: saving.id,
      amountCents: 80_000,
      occurredOn: '2026-12-20',
      description: 'Guardar',
    })
    // 2.000 hoje, 800 saem para a poupança no dia 20: só 1.200 dá para gastar.
    expect((await freeOf(g)).freeCents).toBe(120_000)
  })

  it('B11 fatura com pagamento já marcado para o vencimento sai uma vez só', async () => {
    const { g, bank, card } = book()
    g.addTransaction({
      accountId: card.id,
      amountCents: -50_000,
      occurredOn: '2026-11-20',
      description: 'Compra',
    })
    expect((await freeOf(g)).freeCents).toBe(150_000)
    await g.createTransfer({
      fromAccountId: bank.id,
      toAccountId: card.id,
      amountCents: 50_000,
      occurredOn: '2026-12-15',
      description: 'Pagamento',
    })
    expect((await freeOf(g)).freeCents).toBe(150_000)
  })

  it('B12 conta cadastrada e o mesmo pagamento já marcado para a frente saem uma vez só', async () => {
    const { g, bank } = book()
    await g.saveBill({
      id: 'b1',
      name: 'Aluguel',
      amountCents: 90_000,
      varies: false,
      cadence: 'monthly',
      firstDueOn: '2026-12-20',
      endsOn: null,
      categoryId: null,
      accountId: bank.id,
      seriesKey: null,
    })
    g.addTransaction({
      accountId: bank.id,
      amountCents: -90_000,
      occurredOn: '2026-12-20',
      description: 'Aluguel',
    })
    expect((await freeOf(g)).trail.at(15)?.cents).toBe(110_000)
  })

  it('B13 conta paga à mão, sem marcar, com o mesmo nome e valor, não continua em aberto', async () => {
    const { g, bank } = book()
    await g.saveBill({
      id: 'b1',
      name: 'Aluguel',
      amountCents: 90_000,
      varies: false,
      cadence: 'monthly',
      firstDueOn: '2026-12-10',
      endsOn: null,
      categoryId: null,
      accountId: bank.id,
      seriesKey: null,
    })
    g.addTransaction({
      accountId: bank.id,
      amountCents: -90_000,
      occurredOn: '2026-12-10',
      description: 'Aluguel',
    })
    expect((await freeOf(g)).trail[0]?.cents).toBe(110_000)
  })
})

describe('QA: próxima entrada', () => {
  it('B14 transferência marcada entre contas próprias não é "a próxima entrada" nem encurta o prazo', async () => {
    const { g, bank } = book()
    const other = g.addAccount({ name: 'Outro banco', kind: 'checking', openingBalanceCents: 0 })
    const before = await freeOf(g)
    await g.createTransfer({
      fromAccountId: bank.id,
      toAccountId: other.id,
      amountCents: 50_000,
      occurredOn: '2026-12-13',
      description: 'Mover',
    })
    const after = await freeOf(g)
    expect(after.nextIncome).toBeNull()
    expect(after.perDayCents).toBe(before.perDayCents)
  })
  // O reteste (N1, N6) mostrou o outro lado: só pelo valor e pelo dia, a academia virava a
  // assinatura. Então o app pergunta, e uma resposta basta para a conta sair uma vez só.
  it('B15 conta que volta, cadastrada com outro nome: o app pergunta, e aí sai uma vez só', async () => {
    const { g, bank } = book()
    for (const on of ['2026-08-20', '2026-09-20', '2026-10-20', '2026-11-20'])
      g.addTransaction({
        accountId: bank.id,
        amountCents: -12_000,
        occurredOn: on,
        description: 'NET SERVICOS SA',
      })
    await g.saveBill({
      id: 'b1',
      name: 'Internet',
      amountCents: 12_000,
      varies: false,
      cadence: 'monthly',
      firstDueOn: '2026-12-20',
      endsOn: null,
      categoryId: null,
      accountId: bank.id,
      seriesKey: null,
    })
    const asked = await loadBills(g, { today: TODAY, from: TODAY, to: '2026-12-31' })
    const [question] = asked.ok ? asked.value.questions : []
    expect(question).toMatchObject({ bill: { name: 'Internet' }, label: 'NET SERVICOS SA' })
    if (question === undefined) return
    await g.saveBill({ ...question.bill, seriesKey: question.hash })
    const free = await freeOf(g)
    // Conta das contas de dezembro: uma só de 120.
    const day = free.trail.find((d) => d.on === '2026-12-20')
    expect(day?.items.map((i) => i.amountCents)).toEqual([-12_000])
  })
})

describe('QA: aviso do banco', () => {
  it('C1 duas compras iguais no mesmo dia: lançar uma não some com a outra', () => {
    const fare = { kind: 'expense' as const, cents: 500, on: TODAY }
    const entries = [{ amountCents: -500, occurredOn: TODAY }]
    const waiting = waitingNotices([fare, { ...fare }], entries)
    expect(waiting).toHaveLength(1)
  })
  it.each([
    ['Compra reprovada', 'Compra de R$ 89,90 reprovada em LOJA X'],
    ['Cartão bloqueado', 'Compra de R$ 89,90 bloqueada por segurança em LOJA X'],
    ['Pix não concluído', 'Seu Pix de R$ 50,00 falhou'],
    ['Compra não foi aprovada', 'Compra de R$ 50,00 sem saldo suficiente em LOJA X'],
  ])('C2 compra que não passou não vira gasto: %s', (title, text) => {
    expect(parseBankNotice(title, text)).toBeNull()
  })
  it('C3 compra aprovada com o limite que sobrou no fim ainda é lida', () => {
    const n = parseBankNotice(
      'Compra aprovada',
      'Compra de R$ 32,00 em PADARIA SOL. Limite disponível: R$ 1.200,00',
    )
    expect(n).toMatchObject({ kind: 'expense', cents: 3200 })
  })
  it('C4 compra parcelada no aviso não entra como se fosse à vista', () => {
    const n = parseBankNotice(
      'Compra aprovada',
      'Compra de R$ 300,00 em 3x aprovada em LOJA FORTE no cartão final 1234',
    )
    expect(n === null || 'installments' in n).toBe(true)
  })
  it('C5 loja com palavra parecida com propaganda ainda é lida', () => {
    expect(
      parseBankNotice('Compra aprovada', 'Compra de R$ 32,00 aprovada em PROMOFARMA'),
    ).not.toBeNull()
  })
})

describe('QA: frase', () => {
  const ctx = {
    today: TODAY,
    accounts: [
      { id: 'inter', name: 'Inter', kind: 'checking' as const },
      { id: 'ci', name: 'Cartão Inter', kind: 'credit_card' as const },
      { id: 'itau', name: 'Itaú', kind: 'checking' as const },
      { id: 'poup', name: 'Poupança', kind: 'savings' as const },
    ],
    categories: [{ id: 'm', name: 'Mercado', kind: 'expense' as const, archivedAt: null }],
    rules: [],
    fallbackAccountId: 'inter',
  }
  const read = (text: string) => {
    const r = parseEntryPhrase(text, ctx)
    return r.ok
      ? {
          kind: r.entry.kind,
          cents: r.entry.amountCents,
          on: r.entry.occurredOn,
          to: r.entry.accountId,
          what: r.entry.description,
        }
      : r.reason
  }
  it.each([
    ['ganhei 100 do pai', { kind: 'income', cents: 10000 }],
    ['salário 2000', { kind: 'income', cents: 200000 }],
    ['estorno 30 loja', { kind: 'income', cents: 3000 }],
    ['almoço 32 crédito inter', { kind: 'expense', cents: -3200, to: 'ci' }],
    ['almoço 32 cartao', { kind: 'expense', cents: -3200, to: 'ci' }],
    ['almoço 32 no cartão', { kind: 'expense', cents: -3200, to: 'ci' }],
    ['pix de 50 pra bia', { kind: 'expense', what: 'Pix pra bia' }],
    ['pix recebido 80 da ana', { kind: 'income', cents: 8000 }],
    ['me pagaram 300 pelo site', { kind: 'income', cents: 30000 }],
    ['bia me devolveu 40', { kind: 'income', cents: 4000 }],
    ['fui no cinema 60', { kind: 'expense', cents: -6000 }],
    ['devolvi 40 pra bia', { kind: 'expense', cents: -4000 }],
    ['2 mil de aluguel', { kind: 'expense', cents: -200000 }],
    ['uber 23,5', { kind: 'expense', cents: -2350 }],
  ])('DD %s', (text, wanted) => {
    expect(read(text)).toMatchObject(wanted)
  })
  it.each([
    ['transferi 200 pro itaú', 'transfer'],
    ['paguei a fatura 500 inter', 'card_payment'],
    ['pix de 200 pra minha poupança', 'transfer'],
    ['guardei 100 na poupança', 'transfer'],
    ['gasolina 50 amanhã', 'future_date'],
    ['tenis 300 em 3x', 'installments'],
  ])('DD %s vira %s', (text, wanted) => {
    expect(read(text)).toBe(wanted)
  })
})
