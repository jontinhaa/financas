import { describe, expect, it } from 'vitest'

import { merchantStats, type MerchantRow } from './merchant.ts'

const row = (id: string, occurredOn: string, amountCents: number, description = 'Padaria Sol') =>
  ({
    id,
    occurredOn,
    amountCents,
    description,
    bankDescription: null,
    transferId: null,
  }) satisfies MerchantRow

describe('merchantStats', () => {
  it('soma a janela de 30 dias e compara com as anteriores', () => {
    const current = row('c', '2026-12-20', -3000)
    const stats = merchantStats(
      [
        current,
        row('b', '2026-12-05', -2000, 'PIX ENVIADO 05/12 Padaria Sol'),
        row('a', '2026-11-10', -4000),
        row('z', '2026-12-19', -9900, 'Outro lugar'),
        row('depois', '2026-12-22', -9900),
      ],
      current,
    )
    expect(stats).toEqual({ times: 2, cents: 5000, usualCents: 4000, previousOn: '2026-12-05' })
  })

  it('na primeira compra, numa receita ou numa transferência não diz nada', () => {
    const current = row('c', '2026-12-20', -3000)
    expect(merchantStats([current], current)).toBeNull()
    expect(merchantStats([], { ...current, amountCents: 100 })).toBeNull()
    expect(merchantStats([], { ...current, transferId: 't' })).toBeNull()
  })

  it('usa a descrição do banco quando a pessoa renomeou', () => {
    const current = { ...row('c', '2026-12-20', -3000, 'Pão'), bankDescription: 'PADARIA SOL' }
    expect(merchantStats([current, row('b', '2026-12-05', -2000)], current)?.times).toBe(2)
  })
})
