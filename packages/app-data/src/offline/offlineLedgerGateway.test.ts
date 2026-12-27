import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'
import { createOfflineLedgerGateway, type LocalStore } from './offlineLedgerGateway.ts'
import { isPendingId } from './queue.ts'

function memoryStore(): LocalStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (name) => Promise.resolve(data.get(name) ?? null),
    setItem: (name, value) => {
      data.set(name, value)
      return Promise.resolve()
    },
    removeItem: (name) => {
      data.delete(name)
      return Promise.resolve()
    },
  }
}

const OWNER = 'ana@exemplo.test'

describe('livro-caixa sem internet', () => {
  let remote: FakeLedgerGateway
  let store: ReturnType<typeof memoryStore>
  let clock: number
  const onChange = vi.fn()

  const build = () =>
    createOfflineLedgerGateway({
      remote,
      store,
      onChange,
      now: () => new Date(clock),
      sendWaitMs: 50,
    })
  const lunch = () => ({
    accountId: remote.accounts[0]?.id ?? '',
    categoryId: remote.category('Mercado').id,
    amountCents: -3200,
    occurredOn: '2026-12-24',
    description: 'Almoço',
  })
  /** Roda os relógios (gravação atrasada e novas tentativas). */
  const settle = (ms = 1000) => vi.advanceTimersByTimeAsync(ms)

  beforeEach(() => {
    vi.useFakeTimers()
    clock = Date.parse('2026-12-24T15:00:00Z')
    onChange.mockClear()
    remote = new FakeLedgerGateway()
    remote.addAccount({ name: 'Banco' })
    remote.addTransaction({ ...lunch(), description: 'Antigo', occurredOn: '2026-12-01' })
    store = memoryStore()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('vínculo do Telegram é sempre conferido: ele muda fora do app', async () => {
    const door = build()
    await door.open(OWNER)
    expect(await door.getTelegramLink()).toEqual({ ok: true, value: { state: 'unlinked' } })
    remote.telegram = {
      state: 'linked',
      linkedAt: '2026-12-24T15:00:00Z',
      quietStart: '22:00',
      quietEnd: '07:00',
    }
    expect(await door.getTelegramLink()).toEqual({ ok: true, value: remote.telegram })
    remote.offline = true
    expect(await door.getTelegramLink()).toEqual({ ok: true, value: remote.telegram })
  })

  it('abre sem rede com os últimos dados e a hora deles', async () => {
    const first = build()
    await first.open(OWNER)
    await first.listAccounts()
    await first.sync()
    await settle()

    remote.offline = true
    clock += 3_600_000
    const second = build()
    await second.open(OWNER)
    const month = await second.listMonthTransactions('2026-12')
    expect(month.ok && month.value.map((t) => t.description)).toEqual(['Antigo'])
    const accounts = await second.listAccounts()
    expect(accounts.ok && accounts.value.map((a) => a.name)).toEqual(['Banco'])
    expect(second.status().syncedAt).toBe('2026-12-24T15:00:00.000Z')
  })

  it('lança sem rede, sobrevive a fechar o app e sobe uma vez só', async () => {
    const first = build()
    await first.open(OWNER)
    await first.sync()
    await settle()
    remote.offline = true
    const created = await first.createTransaction(lunch())
    expect(created.ok && isPendingId(created.value.id)).toBe(true)
    if (created.ok) await first.setTransactionTags(created.value.id, [])
    expect(first.status()).toMatchObject({ offline: true, pending: [{ refused: null }] })
    const amounts = await first.listAllAmounts('2026-12-24')
    expect(amounts.ok && amounts.value.length).toBe(2)

    const second = build()
    await second.open(OWNER)
    const seen = await second.listMonthTransactions('2026-12')
    expect(seen.ok && seen.value.map((t) => t.description)).toEqual(['Almoço', 'Antigo'])

    remote.offline = false
    await second.sync()
    await settle()
    expect(remote.transactions.filter((t) => t.description === 'Almoço')).toHaveLength(1)
    expect(second.status().pending).toEqual([])
    const after = await second.listMonthTransactions('2026-12')
    expect(after.ok && after.value.every((t) => !isPendingId(t.id))).toBe(true)
  })

  it('resposta perdida: tentar de novo não duplica (falha D)', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.loseNextReply = true
    const created = await ledger.createTransaction(lunch())
    expect(created.ok).toBe(true)
    expect(ledger.status().pending).toHaveLength(1)
    await settle(60_000)
    expect(remote.transactions.filter((t) => t.description === 'Almoço')).toHaveLength(1)
    expect(ledger.status().pending).toEqual([])
  })

  it('parcelado e transferência também não duplicam', async () => {
    const card = remote.addAccount({ name: 'Cartão', kind: 'credit_card' })
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.loseNextReply = true
    await ledger.createInstallmentPurchase({
      accountId: card.id,
      categoryId: null,
      description: 'Tênis',
      parcels: [
        { occurredOn: '2026-12-24', amountCents: -5000 },
        { occurredOn: '2027-01-24', amountCents: -5000 },
      ],
    })
    remote.loseNextReply = true
    await ledger.createTransfer({
      fromAccountId: remote.accounts[0]?.id ?? '',
      toAccountId: card.id,
      amountCents: 1000,
      occurredOn: '2026-12-24',
      description: 'Pagamento',
    })
    await settle(120_000)
    expect(remote.transactions.filter((t) => t.description === 'Tênis')).toHaveLength(2)
    expect(remote.transactions.filter((t) => t.description === 'Pagamento')).toHaveLength(2)
    expect(ledger.status().pending).toEqual([])
  })

  it('editou depois de uma falha incerta: vale a versão nova', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.loseNextReply = true
    const created = await ledger.createTransaction(lunch())
    if (!created.ok) throw new Error(created.error)
    remote.offline = true
    await ledger.updateTransaction(created.value.id, { ...lunch(), amountCents: -4500 })
    remote.offline = false
    await settle(60_000)
    const saved = remote.transactions.filter((t) => t.description === 'Almoço')
    expect(saved.map((t) => t.amountCents)).toEqual([-4500])
  })

  it('excluiu antes de confirmar: não fica no servidor', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.loseNextReply = true
    const created = await ledger.createTransaction(lunch())
    if (!created.ok) throw new Error(created.error)
    await ledger.deleteTransaction(created.value.id)
    expect(ledger.status().pending).toEqual([])
    await settle(60_000)
    expect(remote.transactions.map((t) => t.description)).toEqual(['Antigo'])
  })

  it('recusa na hora volta ao formulário; recusa depois fica visível com o motivo', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const wrong = { ...lunch(), accountId: crypto.randomUUID() }
    expect(await ledger.createTransaction(wrong)).toEqual({ ok: false, error: 'not_found' })
    expect(ledger.status().pending).toEqual([])

    remote.offline = true
    const created = await ledger.createTransaction(wrong)
    if (!created.ok) throw new Error(created.error)
    remote.offline = false
    await settle(60_000)
    expect(ledger.status().pending).toMatchObject([{ refused: 'not_found' }])

    await ledger.updateTransaction(created.value.id, lunch())
    await settle(60_000)
    expect(ledger.status().pending).toEqual([])
    expect(remote.transactions.filter((t) => t.description === 'Almoço')).toHaveLength(1)
  })

  it('servidor calado não prende o formulário', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const original = remote.createTransaction
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    remote.createTransaction = async (input, key) => {
      await gate
      return original(input, key)
    }
    const waiting = ledger.createTransaction(lunch())
    await settle(60)
    const created = await waiting
    expect(created.ok && isPendingId(created.value.id)).toBe(true)
    release()
    await settle(1000)
    expect(ledger.status().pending).toEqual([])
    expect(remote.transactions.filter((t) => t.description === 'Almoço')).toHaveLength(1)
  })

  it('desfazer a exclusão devolve a linha, e nada saiu do servidor', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const id = remote.transactions[0]?.id ?? ''
    const held = ledger.holdDelete([id])
    const gone = await ledger.listMonthTransactions('2026-12')
    expect(gone.ok && gone.value).toEqual([])
    held.undo()
    const back = await ledger.listMonthTransactions('2026-12')
    expect(back.ok && back.value).toHaveLength(1)
    expect(remote.transactions).toHaveLength(1)
  })

  it('outra pessoa no aparelho não vê nada; sair apaga cópia e fila', async () => {
    const first = build()
    await first.open(OWNER)
    await first.sync()
    remote.offline = true
    await first.createTransaction(lunch())
    await settle()
    expect([...store.data.keys()].sort()).toEqual(['fin4n.fila', 'fin4n.livro'])

    const other = build()
    await other.open('bia@exemplo.test')
    expect(other.status()).toMatchObject({ hasCopy: false, pending: [] })
    expect(store.data.size).toBe(0)

    await first.forget(false)
    expect(first.status()).toMatchObject({ hasCopy: false, pending: [], syncedAt: null })
  })

  it('sessão que caiu sozinha guarda a fila para a mesma pessoa', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.offline = true
    await ledger.createTransaction(lunch())
    await settle()
    await ledger.forget(true)
    expect([...store.data.keys()]).toEqual(['fin4n.fila'])
    await ledger.open(OWNER)
    expect(ledger.status().pending).toHaveLength(1)
  })

  it('leitura que começou antes de uma gravação não apaga o que foi gravado', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const original = remote.listTransactionsBetween
    let first = true
    remote.listTransactionsBetween = async (from, until) => {
      const result = await original(from, until)
      if (first) {
        first = false
        await ledger.createTransaction(lunch())
      }
      return result
    }
    await ledger.sync()
    const month = await ledger.listMonthTransactions('2026-12')
    expect(month.ok && month.value.map((t) => t.description)).toEqual(['Almoço', 'Antigo'])
  })

  it('devolve o mesmo que o servidor devolveria em cada leitura', async () => {
    const [account] = remote.accounts
    if (account === undefined) throw new Error('sem conta')
    for (let i = 0; i < 40; i++) {
      remote.addTransaction({
        accountId: account.id,
        amountCents: i % 3 === 0 ? 1000 + i : -500 - i,
        occurredOn: `2026-1${String(i % 3)}-${String((i % 27) + 1).padStart(2, '0')}`,
        description: `Item ${String(i)}`,
        ...(i % 7 === 0 && { status: 'pending_review' as const, source: 'import' as const }),
      })
    }
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const same = async <T>(run: (g: FakeLedgerGateway | typeof ledger) => Promise<T>) => {
      expect(await run(ledger)).toEqual(await run(remote))
    }
    await same((g) => g.listMonthTransactions('2026-11'))
    await same((g) => g.listRecentTransactions(5, '2026-12-10'))
    await same((g) => g.listAccountTransactions([account.id]))
    await same((g) => g.listAllAmounts('2026-11-30').then((r) => r.ok && r.value.length))
    await same((g) => g.listPendingReview())
    await same((g) => g.countPendingReview())
    await same((g) => g.listManualTransactions([account.id], '2026-10-05', '2026-11-20'))
    await same((g) => g.listTransactionsBetween('2026-10-01', '2026-12-01'))
    await same((g) => g.firstTransactionDate())
    await same((g) => g.listInsightRows().then((r) => r.ok && r.value.map((x) => x.occurredOn)))
  })

  it('resposta perdida: some com a cópia que chegou, e excluir apaga as duas', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.loseNextReply = true
    const created = await ledger.createTransaction(lunch())
    const send = remote.createTransaction
    remote.createTransaction = () => Promise.resolve({ ok: false, error: 'network' })
    await ledger.sync()
    const names = async () => {
      const month = await ledger.listMonthTransactions('2026-12')
      return month.ok ? month.value.map((t) => t.description) : []
    }
    expect(await names()).toEqual(['Almoço', 'Antigo'])
    remote.createTransaction = send
    if (created.ok) await ledger.deleteTransaction(created.value.id)
    expect(await names()).toEqual(['Antigo'])
    await settle(120_000)
    expect(remote.transactions.map((t) => t.description)).toEqual(['Antigo'])
  })

  it('o id da fila ainda vale depois de subir: excluir, tag, "paguei" e parcela', async () => {
    const card = remote.addAccount({ name: 'Cartão', kind: 'credit_card' })
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.offline = true
    const created = await ledger.createTransaction(lunch())
    await ledger.createInstallmentPurchase({
      accountId: card.id,
      categoryId: null,
      description: 'Tênis',
      parcels: [
        { occurredOn: '2026-12-24', amountCents: -5000 },
        { occurredOn: '2027-01-24', amountCents: -5000 },
      ],
    })
    const seen = await ledger.listTransactionsBetween('2026-12-01', '2027-02-01')
    const second = seen.ok ? seen.value.find((t) => t.installment?.number === 2) : undefined
    remote.offline = false
    await ledger.sync()
    await settle()
    expect(ledger.status().pending).toEqual([])
    const id = created.ok ? created.value.id : ''
    expect(isPendingId(id)).toBe(true)
    await ledger.saveBill({
      id: 'b1',
      name: 'Almoço',
      amountCents: 3200,
      varies: false,
      cadence: 'monthly',
      firstDueOn: '2026-12-24',
      endsOn: null,
      categoryId: null,
      accountId: null,
      seriesKey: null,
    })
    await ledger.saveBillPayment({
      billId: 'b1',
      dueOn: '2026-12-24',
      status: 'paid',
      transactionId: id,
    })
    const real = remote.transactions.find((t) => t.description === 'Almoço')?.id
    expect(remote.billBook.payments[0]?.transactionId).toBe(real)
    const parcel = await ledger.getTransaction(second?.id ?? '')
    expect(parcel).toMatchObject({ ok: true, value: { installment: { number: 2 } } })
    expect(await ledger.deleteTransaction(id)).toEqual({ ok: true, value: undefined })
    expect(remote.transactions.some((t) => t.description === 'Almoço')).toBe(false)
  })

  it('"só esta parcela" sem internet: as outras sobem, e tirar a última desiste da compra', async () => {
    const card = remote.addAccount({ name: 'Cartão', kind: 'credit_card' })
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const buy = (description: string) =>
      ledger.createInstallmentPurchase({
        accountId: card.id,
        categoryId: null,
        description,
        parcels: ['2026-12-24', '2027-01-24'].map((occurredOn) => ({
          occurredOn,
          amountCents: -5000,
        })),
      })
    const rows = async () => {
      const all = await ledger.listAccountTransactions([card.id])
      return all.ok ? all.value : []
    }
    remote.offline = true
    await buy('Tênis')
    const first = (await rows()).find((t) => t.installment?.number === 1)
    await ledger.deleteTransaction(first?.id ?? '')
    expect((await rows()).map((t) => t.installment)).toMatchObject([{ number: 2, count: 2 }])
    remote.offline = false
    await settle(60_000)
    expect(remote.transactions.filter((t) => t.description === 'Tênis')).toMatchObject([
      { installment: { number: 2, count: 2 } },
    ])

    remote.offline = true
    await buy('Fone')
    for (const row of (await rows()).filter((t) => t.description === 'Fone')) {
      await ledger.deleteTransaction(row.id)
    }
    remote.offline = false
    await settle(60_000)
    expect(remote.transactions.some((t) => t.description === 'Fone')).toBe(false)
    expect(ledger.status().pending).toEqual([])
  })

  it('sem nada novo no servidor, não baixa o histórico de novo', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const all = vi.spyOn(remote, 'listTransactionsBetween')
    const later = async (minutes: number) => {
      clock += minutes * 60_000
      await ledger.syncIfStale()
    }
    await later(2)
    await later(2)
    expect(all).toHaveBeenCalledTimes(0)
    // Mudou por fora (site, Telegram, fatura): baixa uma vez.
    const [first] = remote.transactions
    if (first !== undefined) first.description = 'Mudou no site'
    await later(2)
    await later(2)
    expect(all).toHaveBeenCalledTimes(1)
    const month = await ledger.listMonthTransactions('2026-12')
    expect(month.ok && month.value[0]?.description).toBe('Mudou no site')
    // De tempos em tempos, tudo de novo mesmo assim.
    await later(31)
    expect(all).toHaveBeenCalledTimes(2)
  })

  describe('"paguei" sem internet', () => {
    const PAID = { billId: 'b1', dueOn: '2026-12-24', status: 'paid' as const }
    const setup = async () => {
      const ledger = build()
      await ledger.open(OWNER)
      await ledger.sync()
      await ledger.saveBill({
        id: 'b1',
        name: 'Almoço',
        amountCents: 3200,
        varies: false,
        cadence: 'monthly',
        firstDueOn: '2026-12-24',
        endsOn: null,
        categoryId: null,
        accountId: null,
        seriesKey: null,
      })
      await ledger.getBillBook()
      remote.offline = true
      return ledger
    }
    const payments = async (ledger: ReturnType<typeof build>) => {
      const book = await ledger.getBillBook()
      return book.ok ? book.value.payments : []
    }

    it('aparece paga na hora, sobrevive ao app fechado e sobe ligada ao gasto', async () => {
      const ledger = await setup()
      const created = await ledger.createTransaction(lunch())
      const id = created.ok ? created.value.id : ''
      expect(await ledger.saveBillPayment({ ...PAID, transactionId: id })).toMatchObject({
        ok: true,
      })
      expect(await payments(ledger)).toMatchObject([{ transactionId: id }])
      expect(ledger.status().waitingBills).toBe(1)
      expect(await ledger.countWaiting()).toBe(2)

      const again = build()
      expect(await again.countWaiting()).toBe(2)
      await again.open(OWNER)
      remote.offline = false
      await again.sync()
      await settle(60_000)
      const real = remote.transactions.find((t) => t.description === 'Almoço')?.id
      expect(remote.billBook.payments).toMatchObject([{ ...PAID, transactionId: real }])
      expect(await payments(again)).toMatchObject([{ transactionId: real }])
      expect(await again.countWaiting()).toBe(0)
    })

    it('desfazer, ou excluir o gasto que pagava, deixa a conta em aberto', async () => {
      const ledger = await setup()
      await ledger.saveBillPayment({ ...PAID, transactionId: null })
      await ledger.deleteBillPayment('b1', '2026-12-24')
      expect(await payments(ledger)).toEqual([])

      const created = await ledger.createTransaction(lunch())
      const id = created.ok ? created.value.id : ''
      await ledger.saveBillPayment({ ...PAID, transactionId: id })
      await ledger.deleteTransaction(id)
      expect(await payments(ledger)).toEqual([])
      remote.offline = false
      await settle(60_000)
      expect(remote.billBook.payments).toEqual([])
      expect(await ledger.countWaiting()).toBe(0)
    })

    it('desmarcar, marcar com um gasto e excluir o gasto não traz a "paga" antiga (falha V9)', async () => {
      const ledger = await setup()
      remote.offline = false
      await ledger.saveBillPayment({ ...PAID, transactionId: null })
      await ledger.getBillBook()
      remote.offline = true
      await ledger.deleteBillPayment('b1', '2026-12-24')
      const created = await ledger.createTransaction(lunch())
      const id = created.ok ? created.value.id : ''
      await ledger.saveBillPayment({ ...PAID, transactionId: id })
      await ledger.deleteTransaction(id)
      expect(await payments(ledger)).toEqual([])
      remote.offline = false
      await settle(60_000)
      expect(remote.billBook.payments).toEqual([])
    })
  })
})
