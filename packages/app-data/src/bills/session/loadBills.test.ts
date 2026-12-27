import type { Bill } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { loadUpcoming } from '../../dashboard/session/useUpcoming.ts'
import { FakeLedgerGateway } from '../../testing/fakeLedgerGateway.ts'
import { hashedKey, loadBills } from './loadBills.ts'

const TODAY = '2026-12-10'
const RANGE = { today: TODAY, from: '2026-12-01', to: '2027-01-31' }

async function setup() {
  const gateway = new FakeLedgerGateway()
  const account = gateway.addAccount({ name: 'Conta', kind: 'checking' })
  for (const [on, cents] of [
    ['2026-09-12', -12_000],
    ['2026-10-12', -12_000],
    ['2026-11-12', -12_000],
  ] as const) {
    gateway.addTransaction({
      accountId: account.id,
      amountCents: cents,
      occurredOn: on,
      description: 'ACADEMIA FORTE',
    })
  }
  const hash = await hashedKey(gateway, 'ACADEMIA FORTE')
  if (!hash.ok) throw new Error('sem hash')
  const bill: Bill = {
    id: 'b1',
    name: 'Academia',
    amountCents: 12_000,
    varies: false,
    cadence: 'monthly',
    firstDueOn: '2026-12-12',
    endsOn: null,
    categoryId: null,
    accountId: account.id,
    seriesKey: hash.value,
  }
  return { gateway, account, bill }
}
const upcomingOf = async (gateway: FakeLedgerGateway) => {
  const result = await loadUpcoming(gateway, { accounts: gateway.accounts, today: TODAY })
  if (!result.ok) throw new Error(result.error)
  return result.value.items.map((i) => [i.source, i.label, i.on, i.amountCents])
}

describe('loadBills', () => {
  it('a conta cadastrada entra no lugar da série achada, sem contar duas vezes', async () => {
    const { gateway, bill } = await setup()
    expect((await upcomingOf(gateway)).map(([source]) => source)).toEqual(['series'])
    await gateway.saveBill(bill)
    expect(await upcomingOf(gateway)).toEqual([['bill', 'Academia', '2026-12-12', -12_000]])
  })

  it('sem ligação, a conta com o nome do lançamento também não conta duas vezes', async () => {
    const { gateway, bill } = await setup()
    await gateway.saveBill({ ...bill, name: 'Academia Forte', seriesKey: null })
    expect((await upcomingOf(gateway)).map(([source]) => source)).toEqual(['bill'])
  })

  it('a cobrança que chega paga o vencimento e tira do que vem aí', async () => {
    const { gateway, account, bill } = await setup()
    await gateway.saveBill(bill)
    gateway.addTransaction({
      accountId: account.id,
      amountCents: -12_500,
      occurredOn: TODAY,
      description: 'ACADEMIA FORTE',
    })
    const result = await loadBills(gateway, RANGE)
    expect(result.ok && result.value.dues.map((d) => [d.dueOn, d.state, d.amountCents])).toEqual([
      ['2026-12-12', 'paid', 12_500],
      ['2027-01-12', 'due', 12_000],
    ])
    expect(await upcomingOf(gateway)).toEqual([])
  })

  it('"neste mês não tem" tira só aquele vencimento, e desfazer traz de volta', async () => {
    const { gateway, bill } = await setup()
    await gateway.saveBill({ ...bill, seriesKey: null })
    await gateway.saveBillPayment({
      billId: 'b1',
      dueOn: '2026-12-12',
      status: 'skipped',
      transactionId: null,
    })
    const states = async () => {
      const result = await loadBills(gateway, RANGE)
      return result.ok ? result.value.dues.map((d) => d.state) : []
    }
    expect(await states()).toEqual(['skipped', 'due'])
    await gateway.deleteBillPayment('b1', '2026-12-12')
    expect(await states()).toEqual(['due', 'due'])
  })

  it('banco sem as tabelas: nada quebra e o que o app acha sozinho continua', async () => {
    const { gateway } = await setup()
    gateway.billBook.available = false
    const result = await loadBills(gateway, RANGE)
    expect(result).toMatchObject({ ok: true, value: { available: false, bills: [], dues: [] } })
    expect(await upcomingOf(gateway)).toHaveLength(1)
  })
})

describe('receber uma parte', () => {
  it('separa o que veio do que falta, e repetir não desconta de novo', async () => {
    const { gateway } = await setup()
    const [expense] = gateway.transactions
    if (expense === undefined) throw new Error('sem gasto')
    const owed = gateway.addReimbursement({
      expenseTransactionId: expense.id,
      debtorName: 'Bia',
      amountCents: 10_000,
    })
    const pay = () => gateway.receiveReimbursementPart(owed.id, 10_000, 4_000, { on: TODAY })
    expect((await pay()).ok).toBe(true)
    expect(await pay()).toEqual({ ok: false, error: 'not_found' })
    expect(gateway.reimbursements.map((r) => [r.amountCents, r.settledOn])).toEqual([
      [6_000, null],
      [4_000, TODAY],
    ])
  })
})
