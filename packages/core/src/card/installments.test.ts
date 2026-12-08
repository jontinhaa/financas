import { describe, expect, it } from 'vitest'

import { sumCents } from '../money.ts'
import { statementOf } from './cycle.ts'
import { installmentSchedule } from './installments.ts'

const CYCLE = { closingDay: 3, dueDay: 10 }

describe('installmentSchedule', () => {
  it('divide o valor com o centavo que sobra na 1ª parcela', () => {
    const parcels = installmentSchedule({
      purchasedOn: '2026-12-15',
      totalCents: -10000,
      count: 3,
      cycle: CYCLE,
    })
    expect(parcels.map((p) => p.amountCents)).toEqual([-3334, -3333, -3333])
    expect(sumCents(parcels.map((p) => p.amountCents))).toBe(-10000)
    expect(parcels.map((p) => p.number)).toEqual([1, 2, 3])
  })

  it('uma parcela por fatura, no mesmo dia da compra nos meses seguintes', () => {
    const parcels = installmentSchedule({
      purchasedOn: '2026-12-15',
      totalCents: -30000,
      count: 3,
      cycle: CYCLE,
    })
    expect(parcels.map((p) => p.occurredOn)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15'])
    expect(parcels.map((p) => p.statementMonth)).toEqual(['2027-01', '2027-02', '2027-03'])
  })

  it('não pula fevereiro quando o fechamento é no fim do mês', () => {
    // Compra em 30/01 com fechamento no 31: 30/02 não existe, e 28/02 já é o
    // fechamento de fevereiro. A parcela 2 vai para 27/02.
    const cycle = { closingDay: 31, dueDay: 8 }
    const parcels = installmentSchedule({
      purchasedOn: '2027-01-30',
      totalCents: -40000,
      count: 4,
      cycle,
    })
    expect(parcels.map((p) => p.occurredOn)).toEqual([
      '2027-01-30',
      '2027-02-27',
      '2027-03-30',
      '2027-04-29',
    ])
    expect(parcels.map((p) => p.statementMonth)).toEqual([
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
    ])
  })

  it('compra no dia do fechamento abaixo do dia 31 não volta para a fatura anterior', () => {
    // 30/04 é o fechamento (31 vira 30): a compra é da fatura seguinte. Em
    // maio, 30/05 ainda é antes do fechamento (31/05): sem ajuste, a parcela 2
    // ficaria na mesma fatura da 1ª.
    const cycle = { closingDay: 31, dueDay: 8 }
    const parcels = installmentSchedule({
      purchasedOn: '2027-04-30',
      totalCents: -20000,
      count: 2,
      cycle,
    })
    expect(parcels.map((p) => p.statementMonth)).toEqual(['2027-06', '2027-07'])
    expect(parcels[1]?.occurredOn).toBe('2027-05-31')
  })

  it('cada parcela cai na fatura que diz, em qualquer dia do ano', () => {
    for (const cycle of [CYCLE, { closingDay: 25, dueDay: 5 }, { closingDay: 30, dueDay: 7 }]) {
      for (let day = 0; day < 366; day += 7) {
        const purchasedOn = new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10)
        const parcels = installmentSchedule({ purchasedOn, totalCents: -1200, count: 12, cycle })
        const months = parcels.map((p) => statementOf(p.occurredOn, cycle).month)
        expect(months).toEqual(parcels.map((p) => p.statementMonth))
        expect(new Set(months).size).toBe(12)
      }
    }
  })

  it.each([1, 49, 2.5])('recusa %j parcelas', (count) => {
    expect(() =>
      installmentSchedule({ purchasedOn: '2026-12-15', totalCents: -10000, count, cycle: CYCLE }),
    ).toThrow(RangeError)
  })

  it('recusa valor menor que um centavo por parcela', () => {
    expect(() =>
      installmentSchedule({ purchasedOn: '2026-12-15', totalCents: -2, count: 3, cycle: CYCLE }),
    ).toThrow(RangeError)
  })
})
