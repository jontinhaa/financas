import { afterEach, describe, expect, it } from 'vitest'

import { markRecordSeen, recordKey, wasRecordSeen } from './recordSeen.ts'

afterEach(() => {
  localStorage.clear()
})

describe('recordes já vistos', () => {
  it('grava só o tipo e o dia, e lembra depois', () => {
    const key = recordKey('biggest-day', '2026-12-17')
    expect(key).toBe('biggest-day:2026-12-17')
    expect(wasRecordSeen(key)).toBe(false)
    markRecordSeen(key)
    expect(wasRecordSeen(key)).toBe(true)
  })

  it('guarda no máximo 20 chaves e aguenta storage estragado', () => {
    for (let i = 1; i <= 25; i++)
      markRecordSeen(recordKey('biggest-day', `2026-01-${String(i).padStart(2, '0')}`))
    expect(wasRecordSeen('biggest-day:2026-01-01')).toBe(false)
    expect(wasRecordSeen('biggest-day:2026-01-25')).toBe(true)
    localStorage.setItem('financas:recordes-vistos', '{quebrado')
    expect(wasRecordSeen('biggest-day:2026-01-25')).toBe(false)
  })
})
