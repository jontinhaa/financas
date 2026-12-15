import { describe, expect, it } from 'vitest'

import { purchaseHistory } from './history.ts'

const row = (id: string, occurredOn: string, amountCents: number) => ({
  id,
  accountId: 'conta',
  categoryId: null,
  amountCents,
  occurredOn,
  transferId: null,
})

describe('purchaseHistory', () => {
  it('os 3 meses antes do mês de hoje, sem os anteriores ao primeiro lançamento', () => {
    const history = purchaseHistory({
      rows: [
        row('a', '2026-10-05', 500000),
        row('b', '2026-11-06', -1000),
        row('c', '2026-12-01', -9),
      ],
      categories: [],
      reimbursements: [],
      today: '2026-12-15',
      firstActivity: '2026-10-05',
    })
    expect(history.map((h) => h.month)).toEqual(['2026-10', '2026-11'])
    expect(history[0]?.flows).toEqual([
      {
        occurredOn: '2026-10-05',
        accountId: 'conta',
        categoryId: null,
        kind: 'income',
        cents: 500000,
      },
    ])
    expect(history[1]?.flows.map((f) => f.cents)).toEqual([1000])
  })

  it('sem lançamento nenhum, sem histórico', () => {
    expect(
      purchaseHistory({
        rows: [],
        categories: [],
        reimbursements: [],
        today: '2026-12-15',
        firstActivity: null,
      }),
    ).toEqual([])
  })
})
