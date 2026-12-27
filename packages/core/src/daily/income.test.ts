import { describe, expect, it } from 'vitest'

import { upcoming } from '../dashboard/upcoming.ts'
import { detectIncomeSeries } from './income.ts'

const TODAY = '2026-12-24'
const row = (occurredOn: string, amountCents: number, description = 'Salário Empresa') => ({
  id: `${description}${occurredOn}`,
  accountId: 'banco',
  occurredOn,
  amountCents,
  description,
  transferId: null,
  installmentGroupId: null,
  onCard: false,
})
const salary = ['2026-10-05', '2026-11-05', '2026-12-05'].map((d) => row(d, 300000))

describe('detectIncomeSeries', () => {
  it('acha o salário e ignora gasto e entrada avulsa', () => {
    const found = detectIncomeSeries(
      [...salary, row('2026-12-01', 5000, 'Pix Fulano'), row('2026-12-05', -300000, 'Aluguel')],
      TODAY,
    )
    expect(found.map((s) => [s.seriesKey, s.nextOn, s.last.amountCents])).toEqual([
      ['salario empresa', '2027-01-05', 300000],
    ])
  })
})

describe('upcoming com entradas e meses seguidos', () => {
  const base = {
    today: TODAY,
    cardAccountIds: new Set<string>(),
    scheduled: [],
    statements: [],
  }
  const [series] = detectIncomeSeries(salary, TODAY)
  if (series === undefined) throw new Error('sem série')

  it('a entrada soma, e repete se couber mais de uma no período', () => {
    const result = upcoming({
      ...base,
      until: '2027-02-10',
      series: [{ series, label: 'Salário', income: true }],
    })
    expect(result.items.map((i) => [i.on, i.amountCents])).toEqual([
      ['2027-01-05', 300000],
      ['2027-02-05', 300000],
    ])
    expect(new Set(result.items.map((i) => i.key)).size).toBe(2)
  })

  it('entrada atrasada só conta quando aparece; conta atrasada aparece hoje', () => {
    const late = {
      ...series,
      nextOn: '2026-12-20',
      last: { ...series.last, occurredOn: '2026-11-20' },
    }
    const on = (income: boolean) =>
      upcoming({
        ...base,
        until: '2027-01-25',
        series: [{ series: late, label: 'x', income }],
      }).items.map((i) => i.on)
    expect(on(true)).toEqual(['2027-01-20'])
    expect(on(false)).toEqual([TODAY, '2027-01-20'])
  })
})
