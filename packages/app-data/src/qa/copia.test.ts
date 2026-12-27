/** QA do APK, reteste: a cópia do aparelho contra o que está no servidor. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createOfflineLedgerGateway } from '../offline/offlineLedgerGateway.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

function app(remote: FakeLedgerGateway) {
  const data = new Map<string, string>()
  return createOfflineLedgerGateway({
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
}
const all = ['2026-01-01', '2028-01-01'] as const

describe('QA: cópia do aparelho', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-24T15:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('S1 lançado aqui e excluído em outro lugar: some daqui na conferência seguinte', async () => {
    const remote = new FakeLedgerGateway()
    const bank = remote.addAccount({ name: 'Banco' })
    const ledger = app(remote)
    await ledger.open('ana@exemplo.test')
    await ledger.sync()
    await ledger.createTransaction({
      accountId: bank.id,
      categoryId: null,
      amountCents: -5000,
      occurredOn: '2026-12-24',
      description: 'Almoço',
    })
    // Pelo Telegram ou pelo site: "Desfazer".
    remote.transactions = []
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    await ledger.syncIfStale()
    const seen = await ledger.listTransactionsBetween(...all)
    expect(seen.ok && seen.value.length).toBe(0)
    await ledger.forget(false)
  })

  it('S2 parcela excluída enquanto a compra subia não volta para a tela', async () => {
    const remote = new FakeLedgerGateway()
    const card = remote.addAccount({
      name: 'Cartão',
      kind: 'credit_card',
      card: { closingDay: 28, dueDay: 5, limitCents: null },
    })
    const ledger = app(remote)
    await ledger.open('ana@exemplo.test')
    await ledger.sync()
    const read = remote.listAccountTransactions
    let slow = true
    remote.listAccountTransactions = async (ids) => {
      if (slow) return { ok: false, error: 'network' }
      return read(ids)
    }
    remote.loseNextReply = true
    const made = ledger.createInstallmentPurchase({
      accountId: card.id,
      categoryId: null,
      description: 'Tênis',
      parcels: ['2026-12-24', '2027-01-24', '2027-02-24'].map((occurredOn) => ({
        occurredOn,
        amountCents: -10_000,
      })),
    })
    await vi.advanceTimersByTimeAsync(60)
    await made
    // A cópia já traz as três do servidor, com a compra ainda na fila.
    await ledger.sync()
    const before = await ledger.listTransactionsBetween(...all)
    const second = before.ok ? before.value.find((t) => t.installment?.number === 2) : undefined
    await ledger.deleteTransaction(second?.id ?? '')
    slow = false
    await vi.advanceTimersByTimeAsync(40_000)
    const seen = await ledger.listTransactionsBetween(...all)
    expect(remote.transactions).toHaveLength(2)
    expect(seen.ok && seen.value.length).toBe(2)
    await ledger.forget(false)
  })
})
