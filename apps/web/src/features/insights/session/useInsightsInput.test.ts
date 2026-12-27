import { describe, expect, it, vi } from 'vitest'

import type { InsightsHistory } from '@financas/app-data/insights/session/insightsHistory.ts'
import { ok } from '@financas/app-data/ledger/domain/errors.ts'
import { cachedHistory, forgetHistory, HISTORY_MAX_AGE_MS } from './useInsightsInput.ts'

const empty: InsightsHistory = {
  rows: [],
  reimbursements: [],
  recurring: [],
  commitments: { month: '2026-12', open: [], known: [], paidIds: new Set() },
}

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
