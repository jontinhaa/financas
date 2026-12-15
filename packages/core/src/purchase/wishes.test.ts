import { describe, expect, it } from 'vitest'

import { defaultRemindOn, isWishOpen, wishScoreboard } from './wishes.ts'

describe('geladeira', () => {
  it('pergunta 7 dias depois, virando o mês e o ano', () => {
    expect(defaultRemindOn('2026-12-28')).toBe('2027-01-04')
  })

  it('só "esperando" e "ainda quero" aceitam botão', () => {
    expect(isWishOpen('waiting')).toBe(true)
    expect(isWishOpen('still_want')).toBe(true)
    expect(isWishOpen('gave_up')).toBe(false)
    expect(isWishOpen('bought')).toBe(false)
  })

  it('o placar soma só as desistências do ano', () => {
    const board = wishScoreboard(
      [
        { amountCents: 30000, status: 'gave_up', decidedOn: '2026-03-01' },
        { amountCents: 94000, status: 'gave_up', decidedOn: '2026-11-30' },
        { amountCents: 50000, status: 'gave_up', decidedOn: '2025-12-31' },
        { amountCents: 70000, status: 'bought', decidedOn: '2026-05-01' },
        { amountCents: 10000, status: 'waiting', decidedOn: null },
      ],
      '2026',
    )
    expect(board).toEqual({ gaveUpCents: 124000, gaveUpCount: 2 })
  })
})
