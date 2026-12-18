import { describe, expect, it } from 'vitest'

import {
  findRecentTwin,
  LIKELY_REPEAT_WINDOW_MS,
  SAME_ENTRY_WINDOW_MS,
  type TwinCandidate,
} from './recentTwin.ts'

const NOW = new Date('2026-12-14T15:00:00.000Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

const entry = {
  accountId: 'inter',
  amountCents: -3200,
  occurredOn: '2026-12-14',
  description: 'Almoço',
}

const saved = (over: Partial<TwinCandidate & { id: string }> = {}) => ({
  id: 'a',
  ...entry,
  createdAt: ago(30_000),
  ...over,
})

describe('findRecentTwin', () => {
  it('menos de 2 minutos é a mesma chamada: já está lançado', () => {
    const twin = saved({ createdAt: ago(SAME_ENTRY_WINDOW_MS - 1) })
    expect(findRecentTwin([twin], entry, NOW)).toEqual({ kind: 'already_saved', twin })
  })

  it('de 2 a 10 minutos é provável repetição', () => {
    const twin = saved({ createdAt: ago(SAME_ENTRY_WINDOW_MS) })
    expect(findRecentTwin([twin], entry, NOW)).toEqual({ kind: 'likely_repeat', twin })
    const late = saved({ createdAt: ago(LIKELY_REPEAT_WINDOW_MS - 1) })
    expect(findRecentTwin([late], entry, NOW).kind).toBe('likely_repeat')
  })

  it('10 minutos ou mais não é gêmeo', () => {
    const old = saved({ createdAt: ago(LIKELY_REPEAT_WINDOW_MS) })
    expect(findRecentTwin([old], entry, NOW)).toEqual({ kind: 'none' })
  })

  it('descrição compara sem acento e sem caixa', () => {
    expect(findRecentTwin([saved({ description: 'ALMOCO' })], entry, NOW).kind).toBe(
      'already_saved',
    )
  })

  it('outra conta, outro valor, outra data ou outra descrição não é gêmeo', () => {
    const others = [
      saved({ accountId: 'nubank' }),
      saved({ amountCents: -3201 }),
      saved({ amountCents: 3200 }),
      saved({ occurredOn: '2026-12-13' }),
      saved({ description: 'Almoço com a equipe' }),
    ]
    expect(findRecentTwin(others, entry, NOW)).toEqual({ kind: 'none' })
  })

  it('fica com o gêmeo mais recente', () => {
    const older = saved({ id: 'velho', createdAt: ago(5 * 60 * 1000) })
    const newer = saved({ id: 'novo', createdAt: ago(10_000) })
    expect(findRecentTwin([older, newer], entry, NOW)).toEqual({
      kind: 'already_saved',
      twin: newer,
    })
  })

  it('relógio do banco à frente conta como recém-gravado; data ilegível não conta', () => {
    const ahead = saved({ createdAt: new Date(NOW.getTime() + 5000).toISOString() })
    expect(findRecentTwin([ahead], entry, NOW).kind).toBe('already_saved')
    expect(findRecentTwin([saved({ createdAt: 'ontem' })], entry, NOW)).toEqual({
      kind: 'none',
    })
  })
})
