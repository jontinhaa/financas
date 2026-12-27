import { balancesByAccount, cardStatements } from '@financas/core'

import { createDemoLedger } from './demoLedger.ts'

const TODAY = '2026-12-24'

describe('demonstração', () => {
  const ledger = createDemoLedger(TODAY)

  it('gera sempre os mesmos lançamentos', () => {
    const shape = (l: typeof ledger) => l.transactions.map((t) => [t.occurredOn, t.amountCents])
    expect(shape(createDemoLedger(TODAY))).toEqual(shape(ledger))
  })

  it('fecha a conta: nenhuma fatura vencida e nenhum saldo negativo fora do cartão', () => {
    const card = ledger.accounts.find((a) => a.card !== null)
    if (card?.card == null) throw new Error('sem cartão')
    const statements = cardStatements({
      entries: ledger.transactions.filter((t) => t.accountId === card.id),
      cycle: card.card,
      openingBalanceCents: 0,
      today: TODAY,
    })
    expect(statements.filter((s) => s.status === 'overdue')).toEqual([])
    const past = ledger.transactions.filter((t) => t.occurredOn <= TODAY)
    const balances = balancesByAccount(ledger.accounts, past)
    for (const account of ledger.accounts) {
      if (account.id !== card.id) expect(balances.get(account.id)).toBeGreaterThan(0)
    }
  })
})
