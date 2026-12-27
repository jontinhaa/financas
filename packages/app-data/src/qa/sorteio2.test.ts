/** QA do APK, reteste: histórias sorteadas com parcelas, "paguei", desfazer e resposta perdida. */
import { expect, it, vi } from 'vitest'

import { createOfflineLedgerGateway } from '../offline/offlineLedgerGateway.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

/** Rodei com 12 mil; no CI bastam estas. */
const STORIES = 150
const DUES = ['2026-12-05', '2027-01-05', '2027-02-05']

function dice(seed: number) {
  let s = seed
  return (min: number, max: number) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return min + ((s >> 8) % (max - min + 1))
  }
}

it('R1 parcelas, contas pagas, desfazer, queda no meio e app fechado: o servidor fica igual ao que a pessoa fez', async () => {
  vi.useFakeTimers()
  try {
    for (let story = 1; story <= STORIES; story++) {
      vi.setSystemTime(new Date('2026-12-24T15:00:00Z'))
      const roll = dice(story * 131)
      const remote = new FakeLedgerGateway()
      const bank = remote.addAccount({ name: 'Banco' })
      const card = remote.addAccount({
        name: 'Cartão',
        kind: 'credit_card',
        card: { closingDay: 28, dueDay: 5, limitCents: null },
      })
      remote.billBook.available = true
      remote.billBook.bills = [
        {
          id: 'luz',
          name: 'Luz',
          amountCents: 9000,
          varies: false,
          cadence: 'monthly',
          firstDueOn: DUES[0] ?? '',
          endsOn: null,
          categoryId: null,
          accountId: null,
          seriesKey: null,
        },
      ] as typeof remote.billBook.bills
      const data = new Map<string, string>()
      const net = { down: false, lose: false, slow: false }
      let life = { on: true }
      /** Toda chamada passa por aqui: rede fora, resposta perdida ou demorada. */
      const build = () => {
        life.on = false
        const mine = { on: true }
        life = mine
        const wire = new Proxy(remote, {
          get: (target, name) => {
            const value: unknown = Reflect.get(target, name)
            if (typeof value !== 'function') return value
            return async (...args: unknown[]) => {
              const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
              if (net.slow) await wait(30)
              if (!mine.on) return new Promise(() => undefined)
              if (net.down) return { ok: false, error: 'network' }
              const result: unknown = await (value as (...a: unknown[]) => unknown).apply(
                target,
                args,
              )
              const lost = net.lose && /^(create|update|delete|save|cancel)/.test(String(name))
              if (net.slow) await wait(30)
              if (!life.on || life !== mine) return new Promise(() => undefined)
              if (lost) {
                net.lose = false
                return { ok: false, error: 'network' }
              }
              return result
            }
          },
        })
        return createOfflineLedgerGateway({
          remote: wire,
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
      const settle = async <T>(p: Promise<T>): Promise<T> => {
        await vi.advanceTimersByTimeAsync(400)
        return p
      }
      await settle(ledger.open('ana@exemplo.test'))
      await settle(ledger.sync())
      /** Nome (e parcela) → valor. */
      const want = new Map<string, number>()
      const paid = new Map<string, string | null>()
      const log: string[] = []
      const nameOf = (t: { description: string; installment: { number: number } | null }) =>
        t.installment === null ? t.description : `${t.description}/${String(t.installment.number)}`
      const seen = async () => {
        const all = await settle(ledger.listTransactionsBetween('2026-01-01', '2028-01-01'))
        return all.ok ? all.value : []
      }
      /** `doubt`: resposta perdida numa mudança direta no servidor; a pessoa viu erro, vale o que ficou. */
      const doubt = new Set<string>()
      /** Vencimento cujo gasto foi excluído ainda na fila: volta ao que o servidor dizia antes. */
      const murky = new Set<string>()
      for (let step = 0; step < 16; step++) {
        const what = roll(0, 11)
        if (what <= 1) {
          const name = `g${String(step)}`
          const cents = -roll(1, 9999)
          if (roll(0, 2) === 0) net.lose = true
          const got = await settle(
            ledger.createTransaction({
              accountId: bank.id,
              categoryId: null,
              amountCents: cents,
              occurredOn: '2026-12-24',
              description: name,
            }),
          )
          net.lose = false
          log.push(`cria ${name} ${got.ok ? 'ok' : got.error}`)
          if (got.ok) want.set(name, cents)
        } else if (what <= 3) {
          const name = `p${String(step)}`
          if (roll(0, 2) === 0) net.lose = true
          const got = await settle(
            ledger.createInstallmentPurchase({
              accountId: card.id,
              categoryId: null,
              description: name,
              parcels: ['2026-12-24', '2027-01-24', '2027-02-24'].map((occurredOn) => ({
                occurredOn,
                amountCents: -1000,
              })),
            }),
          )
          net.lose = false
          log.push(`parcela ${name} ${got.ok ? 'ok' : got.error}`)
          if (got.ok) for (const n of [1, 2, 3]) want.set(`${name}/${String(n)}`, -1000)
        } else if (what <= 6) {
          const rows = await seen()
          const row = rows[roll(0, Math.max(rows.length - 1, 0))]
          if (row !== undefined) {
            const name = nameOf(row)
            if (roll(0, 3) === 0) net.lose = true
            const done = await settle(ledger.deleteTransaction(row.id))
            net.lose = false
            log.push(`apaga ${name} ${done.ok ? 'ok' : done.error}`)
            if (done.ok) {
              want.delete(name)
              for (const [due, by] of paid) {
                if (by !== name) continue
                paid.delete(due)
                murky.add(due)
              }
            } else doubt.add(name)
          }
        } else if (what === 7) {
          const rows = (await seen()).filter((t) => t.installment === null)
          const row = rows[roll(0, Math.max(rows.length - 1, 0))]
          const due = DUES[roll(0, 2)] ?? ''
          const done = await settle(
            ledger.saveBillPayment({
              billId: 'luz',
              dueOn: due,
              status: 'paid',
              transactionId: row?.id ?? null,
            }),
          )
          log.push(`paga ${due} com ${row?.description ?? 'nada'} ${done.ok ? 'ok' : done.error}`)
          if (done.ok) paid.set(due, row?.description ?? null)
        } else if (what === 8) {
          const due = DUES[roll(0, 2)] ?? ''
          const done = await settle(ledger.deleteBillPayment('luz', due))
          log.push(`desmarca ${due} ${done.ok ? 'ok' : done.error}`)
          if (done.ok) paid.delete(due)
        } else if (what === 9) {
          net.down = !net.down
          log.push(net.down ? 'sem rede' : 'com rede')
        } else if (what === 10) {
          net.slow = !net.slow
          log.push(net.slow ? 'lenta' : 'rápida')
        } else {
          ledger = build()
          await settle(ledger.open('ana@exemplo.test'))
          void ledger.syncIfStale()
          log.push('fecha e abre')
        }
        await vi.advanceTimersByTimeAsync(roll(0, 1) === 0 ? 10 : 5000)
      }
      net.down = false
      net.slow = false
      await vi.advanceTimersByTimeAsync(900_000)
      const told = `história ${String(story)}: ${log.join(', ')}`
      const names = new Map(remote.transactions.map((t) => [t.id, nameOf(t)]))
      const list = (m: Iterable<[string, number]>) =>
        [...m]
          .filter(([n]) => !doubt.has(n))
          .map(([n, c]) => `${n}:${String(c)}`)
          .sort()
      expect(list(remote.transactions.map((t) => [nameOf(t), t.amountCents])), told).toEqual(
        list(want),
      )
      const book = remote.billBook.payments
        .filter((p) => p.transactionId === null || names.has(p.transactionId))
        .map(
          (p) =>
            `${p.dueOn}:${p.transactionId === null ? '-' : (names.get(p.transactionId) ?? 'sumiu')}`,
        )
        .sort()
      const wantPaid = [...paid].map(([d, by]) => `${d}:${by ?? '-'}`).sort()
      const clear = (list: string[]) => list.filter((l) => !murky.has(l.slice(0, 10)))
      if (doubt.size === 0) expect(clear(book), told).toEqual(clear(wantPaid))
      // No banco, excluir o gasto leva junto o "paguei" ligado a ele.
      await settle(ledger.syncIfStale())
      const screen = await ledger.listTransactionsBetween('2026-01-01', '2028-01-01')
      if (doubt.size === 0)
        expect(screen.ok && screen.value.length, `${told} (tela)`).toBe(remote.transactions.length)
      await ledger.forget(false)
    }
  } finally {
    vi.useRealTimers()
  }
}, 600_000)
