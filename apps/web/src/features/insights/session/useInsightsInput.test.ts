import { describe, expect, it, vi } from 'vitest'

import { ok } from '../../ledger/domain/errors.ts'
import { FakeLedgerGateway } from '../../../test/fakeLedgerGateway.ts'
import {
  cachedHistory,
  forgetHistory,
  HISTORY_MAX_AGE_MS,
  loadInsightsHistory,
  type InsightsHistory,
} from './useInsightsInput.ts'

const empty: InsightsHistory = { rows: [], reimbursements: [], recurring: [] }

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
    const result = await loadInsightsHistory(gateway, [card.id], '2026-12-17')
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

  it('erro na leitura volta como erro', async () => {
    const gateway = new FakeLedgerGateway()
    gateway.failNext = 'network'
    const result = await loadInsightsHistory(gateway, [], '2026-12-17')
    expect(result).toEqual({ ok: false, error: 'network' })
  })
})

describe('cachedHistory', () => {
  it('na mesma sessão, a segunda tela não lê de novo', async () => {
    const session = {}
    const load = vi.fn(() => Promise.resolve(ok(empty)))
    await cachedHistory(session, 'k', load, 0)
    await cachedHistory(session, 'k', load, 1000)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('depois do prazo, outra chave ou outra sessão, lê de novo', async () => {
    const session = {}
    const load = vi.fn(() => Promise.resolve(ok(empty)))
    await cachedHistory(session, 'k', load, 0)
    await cachedHistory(session, 'k', load, HISTORY_MAX_AGE_MS)
    await cachedHistory(session, 'outro-dia', load, HISTORY_MAX_AGE_MS)
    await cachedHistory({}, 'outro-dia', load, HISTORY_MAX_AGE_MS)
    expect(load).toHaveBeenCalledTimes(4)
  })

  it('erro não fica guardado, e esquecer força a leitura', async () => {
    const session = {}
    const failing = vi.fn(() => Promise.resolve({ ok: false as const, error: 'network' as const }))
    await cachedHistory(session, 'k', failing, 0)
    await Promise.resolve()
    const load = vi.fn(() => Promise.resolve(ok(empty)))
    await cachedHistory(session, 'k', load, 1)
    expect(load).toHaveBeenCalledTimes(1)
    forgetHistory(session)
    await cachedHistory(session, 'k', load, 2)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('leitura que explode vira erro e não fica guardada', async () => {
    const session = {}
    const throwing = vi.fn(() => Promise.reject(new Error('quebrou')))
    await expect(cachedHistory(session, 'k', throwing, 0)).resolves.toEqual({
      ok: false,
      error: 'unknown',
    })
    const load = vi.fn(() => Promise.resolve(ok(empty)))
    await cachedHistory(session, 'k', load, 1)
    expect(load).toHaveBeenCalledTimes(1)
  })
})
