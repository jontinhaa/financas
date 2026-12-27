/** Falha Z1: sem internet há mais de uma hora, a sessão vence e nome novo fica sem hash. */
import { seriesKeyOf, shiftMonth, type Bill } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { loadBills } from '../bills/session/loadBills.ts'
import { loadToday } from '../daily/loadToday.ts'
import { loadDashboard } from '../dashboard/session/loadDashboard.ts'
import { cachedInsights } from '../insights/session/useInsights.ts'
import { fail } from '../ledger/domain/errors.ts'
import { noteLedgerChange } from '../ledger/session/ledgerWrites.ts'
import { loadPlans } from '../plans/session/loadPlans.ts'
import { loadRecurring } from '../recurring/session/recurringData.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

const today = '2026-12-15'
const LIGHT = 'EQUATORIAL PARA'

/** Quatro meses de mercado e luz, com a luz cadastrada e ligada ao nome do extrato. */
async function book() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Banco Sol', openingBalanceCents: 500_000 })
  const add = (occurredOn: string, description: string, cents: number) =>
    ledger.addTransaction({
      accountId: bank.id,
      categoryId: null,
      amountCents: -cents,
      occurredOn,
      description,
    })
  for (let back = 4; back >= 1; back--) {
    const month = shiftMonth('2026-12', -back)
    add(`${month}-04`, 'Mercado Exemplo', 20_000)
    add(`${month}-20`, LIGHT, 14_000 + back * 100)
  }
  const hash = await ledger.hashSeriesKey(seriesKeyOf(LIGHT) ?? '')
  if (!hash.ok) throw new Error('sem hash')
  const light: Bill = {
    id: 'luz',
    name: 'Luz',
    amountCents: 15_000,
    varies: true,
    cadence: 'monthly',
    firstDueOn: '2026-08-20',
    endsOn: null,
    categoryId: null,
    accountId: null,
    seriesKey: hash.value,
  }
  ledger.billBook.available = true
  ledger.billBook.bills.push(light)
  const query = {
    month: '2026-12',
    today,
    accounts: ledger.accounts,
    categories: ledger.categories,
  }
  /** O que já tinha hash continua com ele, como na cópia do aparelho. */
  const known = new Map<string, string>()
  const real = ledger.hashSeriesKey
  let down = false
  ledger.hashSeriesKey = async (key) => {
    const found = known.get(key)
    if (found !== undefined) return { ok: true, value: found }
    if (down) return fail('unknown')
    const made = await real(key)
    if (made.ok) known.set(key, made.value)
    return made
  }
  const readAll = () => {
    noteLedgerChange()
    return Promise.all([
      loadDashboard(ledger, query),
      cachedInsights(ledger, query),
      loadToday(ledger, query),
      loadPlans(ledger, query),
    ])
  }
  return {
    ledger,
    add,
    query,
    readAll,
    loseSession: () => {
      down = true
    },
  }
}

describe('nome novo sem sessão', () => {
  it('Início, Painéis, livre por dia e Planos continuam abrindo', async () => {
    const { add, readAll, loseSession } = await book()
    expect((await readAll()).map((r) => r.ok)).toEqual([true, true, true, true])
    loseSession()
    add(today, 'Padaria Nova', 700)
    expect((await readAll()).map((r) => r.ok)).toEqual([true, true, true, true])
  })

  it('a conta ligada segue reconhecida, e o nome sem hash não vira pergunta para gravar', async () => {
    const { ledger, add, readAll, loseSession, query } = await book()
    await readAll()
    loseSession()
    add('2026-12-14', 'Loja Nova de Luz', 15_000)
    noteLedgerChange()
    const bills = await loadBills(ledger, { today, from: '2026-11-01', to: '2026-12-31' })
    if (!bills.ok) throw new Error(bills.error)
    expect(bills.value.questions).toEqual([])
    expect(bills.value.dues.find((d) => d.dueOn === '2026-11-20')?.charge).not.toBeNull()
    expect(bills.value.dues.find((d) => d.dueOn === '2026-12-20')?.charge ?? null).toBeNull()
    expect((await loadRecurring(ledger, query)).ok).toBe(true)
  })
})
