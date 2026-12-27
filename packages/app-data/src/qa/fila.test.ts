/** QA do APK: tentativas de quebrar a fila sem internet. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createOfflineLedgerGateway, type LocalStore } from '../offline/offlineLedgerGateway.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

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

describe('QA: fila', () => {
  let remote: FakeLedgerGateway
  let store: ReturnType<typeof memoryStore>
  const build = () =>
    createOfflineLedgerGateway({
      remote,
      store,
      onChange: () => undefined,
      now: () => new Date(Date.now()),
      sendWaitMs: 50,
    })
  const lunch = () => ({
    accountId: remote.accounts[0]?.id ?? '',
    categoryId: null,
    amountCents: -3200,
    occurredOn: '2026-12-24',
    description: 'Almoço',
  })
  const settle = (ms = 1000) => vi.advanceTimersByTimeAsync(ms)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-24T15:00:00Z'))
    remote = new FakeLedgerGateway()
    remote.addAccount({ name: 'Banco' })
    store = memoryStore()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** A gravação chegou, mas a leitura de volta demora: é a rede ruim do celular. */
  async function whileReadingBack() {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    const read = remote.getTransaction
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    remote.getTransaction = async (id) => {
      await gate
      return read(id)
    }
    const waiting = ledger.createTransaction(lunch())
    await settle(60)
    const created = await waiting
    if (!created.ok) throw new Error(created.error)
    return { ledger, id: created.value.id, release }
  }

  it('A1 excluir enquanto a confirmação volta: não pode ficar no servidor', async () => {
    const { ledger, id, release } = await whileReadingBack()
    expect(await ledger.deleteTransaction(id)).toEqual({ ok: true, value: undefined })
    release()
    await settle(120_000)
    expect(remote.transactions.map((t) => t.description)).toEqual([])
  })

  it('A2 corrigir o valor enquanto a confirmação volta: vale o valor novo', async () => {
    const { ledger, id, release } = await whileReadingBack()
    const changed = await ledger.updateTransaction(id, { ...lunch(), amountCents: -9900 })
    expect(changed.ok).toBe(true)
    release()
    await settle(120_000)
    expect(remote.transactions.map((t) => t.amountCents)).toEqual([-9900])
  })

  it('A3 subiu com a tela de detalhe aberta: editar com o id antigo ainda acha o lançamento', async () => {
    const { ledger, id, release } = await whileReadingBack()
    release()
    await settle(1000)
    const changed = await ledger.updateTransaction(id, { ...lunch(), amountCents: -9900 })
    expect(changed).toEqual({ ok: true, value: undefined })
  })

  it('A4 resposta perdida: enquanto não confirma, o gasto não aparece duas vezes', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.sync()
    remote.loseNextReply = true
    await ledger.createTransaction(lunch())
    // A internet volta, mas o envio seguinte ainda não respondeu.
    remote.createTransaction = () => new Promise(() => undefined)
    await ledger.sync()
    const month = await ledger.listMonthTransactions('2026-12')
    expect(month.ok && month.value.map((t) => t.amountCents)).toEqual([-3200])
  })

  it('A5 lista relida por trás, começada antes de gravar, não esconde o que foi gravado', async () => {
    const ledger = build()
    await ledger.open(OWNER)
    await ledger.listAccounts()
    await settle(61_000)
    const read = remote.listAccounts
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    let first = true
    remote.listAccounts = async () => {
      const result = await read()
      const copy = result.ok ? { ...result, value: [...result.value] } : result
      if (first) {
        first = false
        await gate
      }
      return copy
    }
    await ledger.listAccounts()
    const created = await ledger.createAccount({
      name: 'Nova',
      kind: 'checking',
      openingBalanceCents: 0,
      card: null,
    })
    expect(created.ok).toBe(true)
    release()
    await settle(1)
    const after = await ledger.listAccounts()
    expect(after.ok && after.value.map((a) => a.name).sort()).toEqual(['Banco', 'Nova'])
  })
})
