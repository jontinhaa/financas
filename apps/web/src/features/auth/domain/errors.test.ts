import { describe, expect, it } from 'vitest'

import { recoveryRegenLimitMessage, recoveryRegenWindowEnd } from './errors.ts'

describe('limite de lotes de códigos', () => {
  it('libera na próxima hora cheia, como a janela fixa do banco', () => {
    expect(recoveryRegenWindowEnd(new Date('2026-12-07T14:10:30Z')).toISOString()).toBe(
      '2026-12-07T15:00:00.000Z',
    )
    // Exatamente na virada já é a janela nova: libera na hora seguinte.
    expect(recoveryRegenWindowEnd(new Date('2026-12-07T15:00:00Z')).toISOString()).toBe(
      '2026-12-07T16:00:00.000Z',
    )
  })

  it('a mensagem diz a hora (no relógio do aparelho) e que os códigos guardados valem', () => {
    const text = recoveryRegenLimitMessage(new Date('2026-12-07T14:10:30Z'))
    // Os testes rodam em UTC.
    expect(text).toContain('às 15:00')
    expect(text).toContain('continuam valendo')
  })
})
