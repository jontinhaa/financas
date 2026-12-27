import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../../testing/fakeLedgerGateway.ts'
import { loadInsightsHistory } from './insightsHistory.ts'

describe('loadInsightsHistory', () => {
  it('lê o histórico inteiro, do mais antigo ao mais novo, na forma do core', async () => {
    const gateway = new FakeLedgerGateway()
    const card = gateway.addAccount({ kind: 'credit_card', name: 'Cartão' })
    gateway.addTransaction({
      accountId: card.id,
      amountCents: -3000,
      occurredOn: '2026-12-10',
      description: 'LOJA 2/3',
      installment: { groupId: 'g1', number: 2, count: 3 },
    })
    gateway.addTransaction({
      accountId: card.id,
      amountCents: -1000,
      occurredOn: '2024-01-05',
      description: 'PADARIA',
    })
    const result = await loadInsightsHistory(gateway, [card], '2026-12-17')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.rows.map((r) => r.occurredOn)).toEqual(['2024-01-05', '2026-12-10'])
    expect(result.value.rows[1]).toMatchObject({
      installmentGroupId: 'g1',
      installmentNumber: 2,
      installmentCount: 3,
    })
    expect(result.value.recurring).toEqual([])
  })

  it('conta a pagar que se repete conta como fixa; a de uma vez só, não', async () => {
    const gateway = new FakeLedgerGateway()
    const bank = gateway.addAccount({ name: 'Banco' })
    const bill = (name: string, cadence: 'monthly' | 'once') => {
      const paid = gateway.addTransaction({
        accountId: bank.id,
        amountCents: -85000,
        occurredOn: '2026-12-10',
        description: name,
      })
      const id = crypto.randomUUID()
      gateway.billBook.bills.push({
        id,
        name,
        amountCents: 85000,
        varies: false,
        cadence,
        firstDueOn: '2026-12-10',
        endsOn: null,
        categoryId: null,
        accountId: bank.id,
        seriesKey: null,
      })
      gateway.billBook.payments.push({
        billId: id,
        dueOn: '2026-12-10',
        status: 'paid',
        transactionId: paid.id,
      })
    }
    bill('Aluguel', 'monthly')
    bill('Conserto do portão', 'once')
    const result = await loadInsightsHistory(gateway, [bank], '2026-12-17')
    expect(result.ok && result.value.recurring).toEqual([
      { seriesKey: 'aluguel', cadence: 'monthly', status: 'confirmed' },
    ])
  })

  it('erro na leitura volta como erro', async () => {
    const gateway = new FakeLedgerGateway()
    gateway.failNext = 'network'
    const result = await loadInsightsHistory(gateway, [], '2026-12-17')
    expect(result).toEqual({ ok: false, error: 'network' })
  })
})
