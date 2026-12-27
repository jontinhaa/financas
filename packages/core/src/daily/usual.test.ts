import { describe, expect, it } from 'vitest'

import { usualEntries, type UsualRow } from './usual.ts'

// Quinta-feira, 24/12/2026, 12:30 em Belém.
const NOW = new Date('2026-12-24T15:30:00Z')
const row = (over: Partial<UsualRow>): UsualRow => ({
  accountId: 'banco',
  categoryId: 'mercado',
  amountCents: -1500,
  occurredOn: '2026-12-17',
  description: 'Almoço',
  transferId: null,
  installment: null,
  source: 'manual',
  createdAt: '2026-12-17T15:20:00Z',
  ...over,
})
const three = (over: Partial<UsualRow>) => [
  row({ ...over, occurredOn: '2026-12-17' }),
  row({ ...over, occurredOn: '2026-12-10' }),
  row({ ...over, occurredOn: '2026-12-03' }),
]

describe('usualEntries', () => {
  it('só o que se repetiu três vezes nos últimos 90 dias', () => {
    const rows = [
      ...three({}),
      row({ description: 'Uma vez só' }),
      row({ description: 'Duas' }),
      row({ description: 'duas' }),
      ...three({ description: 'Transferência', transferId: 't' }),
      ...three({ description: 'Celular', installment: { groupId: 'g' } }),
    ]
    expect(usualEntries(rows, NOW, 5).map((u) => u.description)).toEqual(['Almoço'])
  })

  it('usa o valor mais comum e a categoria mais recente', () => {
    const rows = [
      row({ amountCents: -1500, createdAt: '2026-12-01T15:00:00Z' }),
      row({ amountCents: -1500, createdAt: '2026-12-02T15:00:00Z' }),
      row({ amountCents: -2200, createdAt: '2026-12-03T15:00:00Z', categoryId: 'restaurante' }),
    ]
    expect(usualEntries(rows, NOW, 5)[0]).toMatchObject({
      amountCents: -1500,
      categoryId: 'restaurante',
      times: 3,
    })
  })

  it('põe na frente o que combina com a hora de agora', () => {
    const rows = [
      ...three({ description: 'Cerveja', createdAt: '2026-12-17T01:00:00Z' }),
      ...three({ description: 'Almoço' }),
    ]
    expect(usualEntries(rows, NOW, 1)[0]?.description).toBe('Almoço')
  })

  it('completa o que a pessoa digita, mesmo visto uma vez só', () => {
    const rows = [row({ description: 'Padaria Sol' }), ...three({})]
    const typed = (startsWith: string) =>
      usualEntries(rows, NOW, 5, { startsWith, minTimes: 1 }).map((u) => u.description)
    expect(typed('sol')).toEqual(['Padaria Sol'])
    expect(typed('almoço')).toEqual(['Almoço'])
    expect(typed('ol')).toEqual([])
  })

  it('a mesma descrição em contas diferentes são duas sugestões', () => {
    expect(usualEntries([...three({}), ...three({ accountId: 'cartao' })], NOW, 5)).toHaveLength(2)
  })
})
