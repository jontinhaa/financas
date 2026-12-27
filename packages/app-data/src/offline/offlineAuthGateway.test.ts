import { describe, expect, it } from 'vitest'

import type { SessionData } from '../auth/data/authGateway.ts'
import { FakeAuthGateway } from '../testing/fakeAuthGateway.ts'
import { createOfflineAuthGateway, OFFLINE_ENTRY_DAYS } from './offlineAuthGateway.ts'

const ready: SessionData = {
  signedIn: true,
  loadFailed: false,
  email: 'ana@exemplo.test',
  currentLevel: 'aal2',
  verifiedFactors: [{ id: 'f', createdAt: '2026-12-01T00:00:00Z' }],
  recoveryCodesRemaining: 8,
  hasCurrentConsent: true,
}
const failed: SessionData = { ...ready, loadFailed: true, email: null, currentLevel: null }

function setup() {
  const data = new Map<string, string>()
  const remote = new FakeAuthGateway()
  let answer: SessionData = ready
  let now = Date.parse('2026-12-24T12:00:00Z')
  remote.loadSession = () => Promise.resolve(answer)
  const gateway = createOfflineAuthGateway(
    remote,
    {
      getItem: (n) => Promise.resolve(data.get(n) ?? null),
      setItem: (n, v) => Promise.resolve(void data.set(n, v)),
      removeItem: (n) => Promise.resolve(void data.delete(n)),
    },
    () => new Date(now),
  )
  return {
    gateway,
    data,
    answer: (s: SessionData) => (answer = s),
    days: (n: number) => (now += n * 86_400_000),
  }
}

describe('entrar sem internet', () => {
  it('quem já entrou por completo continua entrando sem rede', async () => {
    const t = setup()
    await t.gateway.loadSession()
    t.answer(failed)
    expect(await t.gateway.loadSession()).toEqual(ready)
  })

  it('sem entrada completa antes, nada abre', async () => {
    for (const partial of [
      { ...ready, currentLevel: 'aal1' as const, recoveryCodesRemaining: null },
      { ...ready, hasCurrentConsent: false },
      { ...ready, recoveryCodesRemaining: 0 },
    ]) {
      const t = setup()
      t.answer(partial)
      await t.gateway.loadSession()
      expect(t.data.size).toBe(0)
      t.answer(failed)
      expect(await t.gateway.loadSession()).toEqual(failed)
    }
  })

  it('outra conta, tempo demais, relógio para trás ou saída: pede o servidor', async () => {
    const other = setup()
    await other.gateway.loadSession()
    const bia = { ...failed, email: 'bia@exemplo.test' }
    other.answer(bia)
    expect(await other.gateway.loadSession()).toEqual(bia)

    for (const days of [OFFLINE_ENTRY_DAYS, -1]) {
      const t = setup()
      await t.gateway.loadSession()
      t.days(days)
      t.answer(failed)
      expect(await t.gateway.loadSession()).toEqual(failed)
    }

    const left = setup()
    await left.gateway.loadSession()
    await left.gateway.forgetEntry()
    left.answer(failed)
    expect(await left.gateway.loadSession()).toEqual(failed)
  })
})
