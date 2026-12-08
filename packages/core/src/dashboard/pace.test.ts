import { describe, expect, it } from 'vitest'

import type { Flow } from './flows.ts'
import { spendingPace } from './pace.ts'

const spend = (occurredOn: string, cents: number): Flow => ({
  occurredOn,
  accountId: 'conta',
  categoryId: null,
  kind: 'expense',
  cents,
})

describe('spendingPace', () => {
  it('acumula o gasto do mês até hoje e deixa os dias seguintes vazios', () => {
    const points = spendingPace({
      month: '2026-12',
      flows: [spend('2026-12-01', 1000), spend('2026-12-03', 500), spend('2026-12-20', 9000)],
      history: [],
      today: '2026-12-03',
    })
    expect(points).toHaveLength(31)
    expect(points.slice(0, 4).map((p) => p.currentCents)).toEqual([1000, 1000, 1500, null])
    expect(points[0]?.averageCents).toBeNull()
  })

  it('a média usa o acumulado de cada mês anterior no mesmo dia', () => {
    const points = spendingPace({
      month: '2026-12',
      flows: [],
      history: [
        { month: '2026-10', flows: [spend('2026-10-01', 1000)] },
        { month: '2026-11', flows: [spend('2026-11-02', 3000)] },
      ],
      today: '2026-12-15',
    })
    expect(points[0]?.averageCents).toBe(500)
    expect(points[1]?.averageCents).toBe(2000)
  })

  it('mês anterior mais curto repete o último dia', () => {
    const points = spendingPace({
      month: '2027-03',
      flows: [],
      history: [{ month: '2027-02', flows: [spend('2027-02-28', 700)] }],
      today: '2027-03-31',
    })
    expect(points[30]?.averageCents).toBe(700)
  })

  it('mês passado mostra todos os dias; mês futuro, nenhum', () => {
    const args = { flows: [spend('2026-11-30', 100)], history: [], today: '2026-12-08' }
    expect(spendingPace({ ...args, month: '2026-11' }).at(-1)?.currentCents).toBe(100)
    expect(spendingPace({ ...args, month: '2027-01' }).every((p) => p.currentCents === null)).toBe(
      true,
    )
  })

  it('ignora receita e lançamento de outro mês', () => {
    const points = spendingPace({
      month: '2026-12',
      flows: [
        { ...spend('2026-12-01', 1000), kind: 'income' },
        spend('2026-11-30', 999),
        spend('2026-12-01', 250),
      ],
      history: [],
      today: '2026-12-01',
    })
    expect(points[0]?.currentCents).toBe(250)
  })
})
