import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../../testing/fakeLedgerGateway.ts'
import { loadUpcoming } from './useUpcoming.ts'

const TODAY = '2026-12-24'

describe('loadUpcoming', () => {
  it('junta fatura, conta que volta e lançamento marcado, sem transferências', async () => {
    const gateway = new FakeLedgerGateway()
    const bank = gateway.addAccount({ name: 'Banco' })
    const card = gateway.addAccount({
      name: 'Cartão',
      kind: 'credit_card',
      card: { closingDay: 28, dueDay: 5, limitCents: null },
    })
    const add = (accountId: string, occurredOn: string, amountCents: number, description: string) =>
      gateway.addTransaction({ accountId, occurredOn, amountCents, description })
    for (const month of ['2026-09', '2026-10', '2026-11', '2026-12'])
      add(bank.id, `${month}-10`, -85000, 'Aluguel')
    add(card.id, '2026-12-20', -12000, 'Mercado')
    add(bank.id, '2027-01-05', 320000, 'Salário')

    const result = await loadUpcoming(gateway, { accounts: gateway.accounts, today: TODAY })
    if (!result.ok) throw new Error(result.error)
    expect(result.value.items.map((i) => [i.on, i.label, i.amountCents])).toEqual([
      ['2027-01-05', 'Salário', 320000],
      ['2027-01-05', 'Cartão', -12000],
      ['2027-01-10', 'Aluguel', -85000],
    ])
  })

  it('falha de leitura volta como erro', async () => {
    const gateway = new FakeLedgerGateway()
    gateway.failNext = 'network'
    expect(await loadUpcoming(gateway, { accounts: [], today: TODAY })).toEqual({
      ok: false,
      error: 'network',
    })
  })
})
