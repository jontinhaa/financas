/** QA do APK: centenas de histórias sorteadas de fila, queda de rede e app fechado. */
import { expect, it, vi } from 'vitest'

import { createOfflineLedgerGateway } from '../offline/offlineLedgerGateway.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

function dice(seed: number) {
  let s = seed
  return (min: number, max: number) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return min + ((s >> 8) % (max - min + 1))
  }
}

it('J1 rede que vai e volta, resposta perdida e app fechado: no fim, o servidor tem exatamente o que a pessoa fez', async () => {
  vi.useFakeTimers()
  try {
    for (let story = 1; story <= 150; story++) {
      vi.setSystemTime(new Date('2026-12-24T15:00:00Z'))
      const roll = dice(story * 97)
      const remote = new FakeLedgerGateway()
      const account = remote.addAccount({ name: 'Banco' })
      const data = new Map<string, string>()
      const real = remote.createTransaction
      const down = { is: false }
      remote.createTransaction = async (input, key) =>
        down.is ? { ok: false, error: 'network' } : real(input, key)
      const list = remote.listTransactionsBetween
      remote.listTransactionsBetween = async (from, to) =>
        down.is ? { ok: false, error: 'network' } : list(from, to)
      /** App fechado: o que ele ainda faria não chega ao servidor nem ao disco. */
      let life = { on: true }
      const build = () => {
        life.on = false
        const mine = { on: true }
        life = mine
        const never = new Promise<never>(() => undefined)
        const alive = new Proxy(remote, {
          get: (target, name) => {
            const value: unknown = Reflect.get(target, name)
            return typeof value === 'function'
              ? (...args: unknown[]) =>
                  mine.on ? (value as (...a: unknown[]) => unknown).apply(target, args) : never
              : value
          },
        })
        return createOfflineLedgerGateway({
          remote: alive,
          store: {
            getItem: (n) => Promise.resolve(data.get(n) ?? null),
            setItem: (n, v) => Promise.resolve(mine.on ? void data.set(n, v) : undefined),
            removeItem: (n) => Promise.resolve(mine.on ? void data.delete(n) : undefined),
          },
          onChange: () => undefined,
          now: () => new Date(Date.now()),
          sendWaitMs: 50,
        })
      }
      let ledger = build()
      await ledger.open('ana@exemplo.test')
      await ledger.sync()
      /** Nome → valor: o que a pessoa acha que tem. */
      const wanted = new Map<string, number>()
      const log: string[] = []
      const seen = async () => {
        const all = await ledger.listTransactionsBetween('2026-01-01', '2027-01-01')
        return all.ok ? all.value : []
      }
      for (let step = 0; step < 14; step++) {
        const what = roll(0, 9)
        const names = [...wanted.keys()]
        if (what <= 3) {
          const name = `g${String(step)}`
          const cents = -roll(1, 9999)
          if (!down.is && roll(0, 2) === 0) remote.loseNextReply = true
          const made = ledger.createTransaction({
            accountId: account.id,
            categoryId: null,
            amountCents: cents,
            occurredOn: '2026-12-24',
            description: name,
          })
          await vi.advanceTimersByTimeAsync(60)
          const got = await made
          log.push(`cria ${name} ${got.ok ? 'ok' : got.error}`)
          if (got.ok) wanted.set(name, cents)
        } else if (what <= 5 && names.length > 0) {
          const name = names[roll(0, names.length - 1)] ?? ''
          const row = (await seen()).find((t) => t.description === name)
          if (row !== undefined) {
            const cents = -roll(1, 9999)
            const done = await ledger.updateTransaction(row.id, {
              accountId: account.id,
              categoryId: null,
              amountCents: cents,
              occurredOn: '2026-12-24',
              description: name,
            })
            log.push(`edita ${name} ${done.ok ? 'ok' : done.error}`)
            if (done.ok) wanted.set(name, cents)
          }
        } else if (what === 6 && names.length > 0) {
          const name = names[roll(0, names.length - 1)] ?? ''
          const row = (await seen()).find((t) => t.description === name)
          if (row !== undefined) {
            const done = await ledger.deleteTransaction(row.id)
            log.push(`apaga ${name} ${done.ok ? 'ok' : done.error}`)
            if (done.ok) wanted.delete(name)
          }
        } else if (what === 7) {
          down.is = !down.is
          log.push(down.is ? 'sem rede' : 'com rede')
        } else if (what === 8) {
          ledger = build()
          await ledger.open('ana@exemplo.test')
          // Como a primeira tela faz ao ler, com a cópia de mais de um minuto atrás.
          vi.setSystemTime(Date.now() + 61_000)
          void ledger.syncIfStale()
          log.push('fecha e abre')
        }
        await vi.advanceTimersByTimeAsync(roll(0, 1) === 0 ? 10 : 5000)
      }
      down.is = false
      await vi.advanceTimersByTimeAsync(600_000)
      const got = remote.transactions.map((t) => `${t.description}:${String(t.amountCents)}`).sort()
      const want = [...wanted].map(([n, c]) => `${n}:${String(c)}`).sort()
      expect(got, `história ${String(story)}: ${log.join(', ')}`).toEqual(want)
      await ledger.forget(false)
    }
  } finally {
    vi.useRealTimers()
  }
}, 60_000)
