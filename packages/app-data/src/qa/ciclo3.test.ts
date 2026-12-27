/** QA do APK, ciclo 3: parcela na fila, resposta do Financin, tetos e semana. */
import { answerQuestion, parseQuestion, type AnswerData } from '@financas/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { loadToday } from '../daily/loadToday.ts'
import { createOfflineLedgerGateway } from '../offline/offlineLedgerGateway.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

describe('QA: compra parcelada ainda na fila', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-24T15:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  it('E4 apagar só uma parcela não apaga a compra inteira', async () => {
    const remote = new FakeLedgerGateway()
    const card = remote.addAccount({
      name: 'Cartão',
      kind: 'credit_card',
      card: { closingDay: 28, dueDay: 5, limitCents: null },
    })
    const data = new Map<string, string>()
    const ledger = createOfflineLedgerGateway({
      remote,
      store: {
        getItem: (n) => Promise.resolve(data.get(n) ?? null),
        setItem: (n, v) => Promise.resolve(void data.set(n, v)),
        removeItem: (n) => Promise.resolve(void data.delete(n)),
      },
      onChange: () => undefined,
      now: () => new Date(Date.now()),
      sendWaitMs: 50,
    })
    await ledger.open('ana@exemplo.test')
    await ledger.sync()
    remote.createInstallmentPurchase = () => Promise.resolve({ ok: false, error: 'network' })
    const made = ledger.createInstallmentPurchase({
      accountId: card.id,
      categoryId: null,
      description: 'Tênis',
      parcels: ['2026-12-24', '2027-01-24', '2027-02-24'].map((occurredOn) => ({
        occurredOn,
        amountCents: -10_000,
      })),
    })
    await vi.advanceTimersByTimeAsync(100)
    expect((await made).ok).toBe(true)
    const before = await ledger.listAccountTransactions([card.id])
    if (!before.ok) throw new Error('lista')
    expect(before.value).toHaveLength(3)
    const [one] = before.value
    const gone = await ledger.deleteTransaction(one?.id ?? '')
    const after = await ledger.listAccountTransactions([card.id])
    // Ou apaga uma e ficam duas, ou recusa e ficam as três. Nunca some tudo.
    expect(after.ok && after.value.length).toBe(gone.ok ? 2 : 3)
  })
})

describe('QA: app reaberto logo depois', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-24T15:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  it('K1 com a cópia recente, o que está na fila sobe ao abrir, sem esperar outra tela', async () => {
    const remote = new FakeLedgerGateway()
    const bank = remote.addAccount({ name: 'Banco' })
    const data = new Map<string, string>()
    const open = async () => {
      const ledger = createOfflineLedgerGateway({
        remote,
        store: {
          getItem: (n) => Promise.resolve(data.get(n) ?? null),
          setItem: (n, v) => Promise.resolve(void data.set(n, v)),
          removeItem: (n) => Promise.resolve(void data.delete(n)),
        },
        onChange: () => undefined,
        now: () => new Date(Date.now()),
        sendWaitMs: 50,
      })
      await ledger.open('ana@exemplo.test')
      return ledger
    }
    const first = await open()
    await first.sync()
    await vi.advanceTimersByTimeAsync(3000)
    remote.offline = true
    const made = first.createTransaction({
      accountId: bank.id,
      categoryId: null,
      amountCents: -500,
      occurredOn: '2026-12-24',
      description: 'Ônibus',
    })
    await vi.advanceTimersByTimeAsync(60)
    expect((await made).ok).toBe(true)
    const queue = new Map(data)
    await first.forget(false)
    for (const [name, value] of queue) data.set(name, value)
    remote.offline = false
    const second = await open()
    // A primeira tela lê o mês.
    await second.listMonthTransactions('2026-12')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(remote.transactions).toHaveLength(1)
    await second.forget(false)
  })
})

describe('QA: Financin', () => {
  it('D4 "quanto gastei esse mês" não soma o que está marcado para a frente', () => {
    const tx = (id: string, occurredOn: string, amountCents: number) => ({
      id,
      accountId: 'b',
      categoryId: 'c',
      amountCents,
      occurredOn,
      transferId: null,
      description: id,
    })
    const today = '2026-12-15'
    const question = parseQuestion('quanto gastei esse mês?', today)
    if (question === null) throw new Error('não entendeu')
    const answer = answerQuestion(question, {
      today,
      categories: [{ id: 'c', name: 'Casa', kind: 'expense', parentId: null, archivedAt: null }],
      transactions: [tx('1', '2026-12-01', -10_000), tx('2', '2026-12-28', -30_000)],
      budgets: [],
      reimbursements: [],
      balances: { accounts: [], rows: [] },
    } as unknown as AnswerData)
    expect(answer).toMatchObject({ kind: 'spent_total', spentCents: 10_000 })
  })
})

describe('QA: pagar conta sem internet', () => {
  it('E5 o gasto fica na fila e a conta não volta a contar como em aberto', async () => {
    const remote = new FakeLedgerGateway()
    const bank = remote.addAccount({
      name: 'Banco',
      kind: 'checking',
      openingBalanceCents: 200_000,
    })
    await remote.saveBill({
      id: 'b1',
      name: 'Luz',
      amountCents: 15_000,
      varies: false,
      cadence: 'monthly',
      firstDueOn: '2026-12-10',
      endsOn: null,
      categoryId: null,
      accountId: bank.id,
      seriesKey: null,
    })
    const data = new Map<string, string>()
    const ledger = createOfflineLedgerGateway({
      remote,
      store: {
        getItem: (n) => Promise.resolve(data.get(n) ?? null),
        setItem: (n, v) => Promise.resolve(void data.set(n, v)),
        removeItem: (n) => Promise.resolve(void data.delete(n)),
      },
      onChange: () => undefined,
      now: () => new Date('2026-12-10T15:00:00Z'),
      sendWaitMs: 5,
    })
    await ledger.open('ana@exemplo.test')
    await ledger.sync()
    await ledger.getBillBook()
    const down = () => Promise.resolve({ ok: false as const, error: 'network' as const })
    remote.createTransaction = down
    remote.saveBillPayment = down
    // "Paguei, lançar o gasto", como na tela da conta.
    await ledger.createTransaction({
      accountId: bank.id,
      categoryId: null,
      amountCents: -15_000,
      occurredOn: '2026-12-10',
      description: 'Luz',
    })
    await ledger.saveBillPayment({
      billId: 'b1',
      dueOn: '2026-12-10',
      status: 'paid',
      transactionId: null,
    })
    const now = await loadToday(ledger, { accounts: remote.accounts, today: '2026-12-10' })
    if (!now.ok || now.value.free === null) throw new Error('sem conta')
    expect(now.value.free.trail[0]?.cents).toBe(185_000)
    await ledger.forget(false)
  })
})
