import { describe, expect, it } from 'vitest'

import { historyMonths } from './history.ts'
import { debtorKey, openReceivables } from './receivables.ts'

describe('openReceivables', () => {
  it('soma o que cada pessoa ainda deve e ignora o que já foi recebido', () => {
    const summary = openReceivables([
      { debtorName: 'Ana', amountCents: 4000, settledOn: null },
      { debtorName: ' ana ', amountCents: 1500, settledOn: null },
      { debtorName: 'Bruno', amountCents: 9000, settledOn: null },
      { debtorName: 'Ana', amountCents: 7000, settledOn: '2026-12-01' },
    ])
    expect(summary).toEqual({
      totalCents: 14500,
      byDebtor: [
        { debtorName: 'Bruno', owedCents: 9000, count: 1 },
        { debtorName: 'Ana', owedCents: 5500, count: 2 },
      ],
    })
  })

  it('sem nada em aberto', () => {
    expect(openReceivables([])).toEqual({ totalCents: 0, byDebtor: [] })
  })
})

describe('debtorKey', () => {
  it('ignora maiúsculas e espaços repetidos', () => {
    expect(debtorKey('  Lia   Moraes ')).toBe(debtorKey('lia moraes'))
  })
})

describe('historyMonths', () => {
  it('os 3 meses antes do mês mostrado', () => {
    expect(historyMonths('2027-02', '2020-01-01')).toEqual(['2026-11', '2026-12', '2027-01'])
  })

  it('sem os meses de antes do primeiro lançamento', () => {
    expect(historyMonths('2026-12', '2026-11-20')).toEqual(['2026-11'])
    expect(historyMonths('2026-12', '2026-12-01')).toEqual([])
    expect(historyMonths('2026-12', null)).toEqual([])
  })
})
