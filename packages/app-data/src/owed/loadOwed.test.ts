import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'
import { likelyIncomes, loadOwed } from './loadOwed.ts'

const TODAY = '2026-12-20'

function setup() {
  const gateway = new FakeLedgerGateway()
  const account = gateway.addAccount({ name: 'Conta' })
  const add = (occurredOn: string, amountCents: number, description: string) =>
    gateway.addTransaction({ accountId: account.id, occurredOn, amountCents, description })
  const dinner = add('2026-12-02', -20_000, 'Jantar')
  const salary = add('2026-12-05', 320_000, 'Salário')
  const pix = add('2026-12-06', 4_000, 'PIX RECEBIDO BIA SOUZA')
  const freela = add('2026-12-07', 9_900, 'Site')
  const owed = gateway.addReimbursement({
    expenseTransactionId: dinner.id,
    debtorName: 'Bia',
    amountCents: 10_000,
  })
  return { gateway, owed, salary, pix, freela }
}

describe('loadOwed', () => {
  it('junta por pessoa e tira da lista a entrada que já quitou algo', async () => {
    const { gateway, owed, pix } = setup()
    await gateway.receiveReimbursementPart(owed.id, 10_000, 4_000, { transactionId: pix.id })
    const result = await loadOwed(gateway, { today: TODAY, dismissed: new Set() })
    if (!result.ok) throw new Error(result.error)
    expect(result.value.people).toMatchObject([{ name: 'Bia', totalCents: 6_000 }])
    expect(result.value.settled[0]).toMatchObject({ income: { id: pix.id } })
    expect(result.value.incomes.map((t) => t.id)).not.toContain(pix.id)
  })

  it('a entrada com o nome vem antes, e o salário fica por último', () => {
    const { gateway, owed, salary, pix, freela } = setup()
    const incomes = gateway.transactions.filter((t) => t.amountCents > 0)
    expect(likelyIncomes(owed, incomes).map((t) => t.id)).toEqual([pix.id, freela.id, salary.id])
  })
})
