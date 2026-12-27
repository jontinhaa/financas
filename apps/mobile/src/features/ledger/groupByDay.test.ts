import { groupByDay } from './groupByDay.ts'

const row = (occurredOn: string, amountCents: number, transferId: string | null = null) => ({
  occurredOn,
  amountCents,
  transferId,
})

describe('lançamentos por dia', () => {
  it('do mais novo ao mais antigo, somando só o que não é transferência', () => {
    const days = groupByDay([
      row('2026-12-01', -1000),
      row('2026-12-03', -500),
      row('2026-12-03', 2000),
      row('2026-12-03', -90000, 't1'),
    ])
    expect(days.map((d) => [d.date, d.totalCents, d.rows.length])).toEqual([
      ['2026-12-03', 1500, 3],
      ['2026-12-01', -1000, 1],
    ])
  })
})
