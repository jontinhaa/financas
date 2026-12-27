import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'
import { findOtherLeg, turnIntoTransfer } from './pairTransfer.ts'

function setup() {
  const gateway = new FakeLedgerGateway()
  const bank = gateway.addAccount({ name: 'Banco' })
  const card = gateway.addAccount({
    name: 'Cartão',
    kind: 'credit_card',
    card: { closingDay: 28, dueDay: 5, limitCents: null },
  })
  const add = (accountId: string, amountCents: number, occurredOn: string) =>
    gateway.addTransaction({ accountId, amountCents, occurredOn, description: 'Pagamento' })
  return { gateway, bank, card, add }
}

describe('entre as minhas contas', () => {
  it('acha a outra ponta pelo valor e pela data mais perto', () => {
    const { gateway, bank, card, add } = setup()
    const out = add(bank.id, -5000, '2026-12-05')
    add(card.id, 5000, '2026-12-09')
    const near = add(card.id, 5000, '2026-12-06')
    add(card.id, 4000, '2026-12-05')
    add(card.id, 5000, '2026-12-20')
    expect(findOtherLeg(gateway.transactions, out, card.id)?.id).toBe(near.id)
    expect(findOtherLeg(gateway.transactions, out, bank.id)).toBeNull()
  })

  it('junta as duas que existem, sem criar outra', async () => {
    const { gateway, bank, card, add } = setup()
    const transaction = add(bank.id, -5000, '2026-12-05')
    const other = add(card.id, 5000, '2026-12-06')
    const done = await turnIntoTransfer(gateway, {
      transaction,
      accountId: card.id,
      other,
      key: crypto.randomUUID(),
    })
    expect(done).toMatchObject({ ok: true, value: { created: false } })
    expect(gateway.transactions).toHaveLength(2)
    expect(new Set(gateway.transactions.map((t) => t.transferId)).size).toBe(1)
  })

  it('sem a outra ponta, cria e junta; se não der para juntar, não sobra nada', async () => {
    const { gateway, bank, card, add } = setup()
    const transaction = add(bank.id, -5000, '2026-12-05')
    const run = () =>
      turnIntoTransfer(gateway, {
        transaction,
        accountId: card.id,
        other: null,
        key: crypto.randomUUID(),
      })
    expect(await run()).toMatchObject({ ok: true, value: { created: true } })
    expect(gateway.transactions.map((t) => t.amountCents)).toEqual([-5000, 5000])
    // Já é transferência: a segunda vez é recusada, e a ponta criada sai.
    expect(await run()).toMatchObject({ ok: false })
    expect(gateway.transactions).toHaveLength(2)
  })
})
