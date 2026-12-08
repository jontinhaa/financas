import { describe, expect, it } from 'vitest'

import { toLocalDate } from '../time.ts'
import {
  addMonthsClamped,
  dayIn,
  isCardCycle,
  isCardDay,
  lastDayOf,
  statementOf,
  statementPeriod,
} from './cycle.ts'

// Fecha dia 3, vence dia 10: fechamento e vencimento no mesmo mês.
const SAME_MONTH = { closingDay: 3, dueDay: 10 }
// Fecha dia 25, vence dia 5: o vencimento é no mês seguinte ao fechamento.
const NEXT_MONTH = { closingDay: 25, dueDay: 5 }

describe('dias do mês', () => {
  it.each([
    ['2027-02', 28],
    ['2028-02', 29],
    ['2026-04', 30],
    ['2026-12', 31],
  ])('último dia de %s é %i', (month, day) => {
    expect(lastDayOf(month)).toBe(day)
  })

  it('dia 31 vira o último dia do mês curto', () => {
    expect(dayIn('2027-02', 31)).toBe('2027-02-28')
    expect(dayIn('2026-04', 31)).toBe('2026-04-30')
    expect(dayIn('2026-12', 5)).toBe('2026-12-05')
  })

  it('soma meses guardando o dia quando cabe', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonthsClamped('2027-01-31', 2)).toBe('2027-03-31')
    expect(addMonthsClamped('2026-12-15', 1)).toBe('2027-01-15')
    expect(() => addMonthsClamped('2026-02-30', 1)).toThrow(RangeError)
  })
})

describe('validação do ciclo', () => {
  it('aceita dias de 1 a 31, diferentes entre si', () => {
    expect(isCardDay(1)).toBe(true)
    expect(isCardDay(31)).toBe(true)
    expect(isCardCycle(SAME_MONTH)).toBe(true)
  })
  it.each([0, 32, 1.5, Number.NaN, '5'])('recusa o dia %j', (day) => {
    expect(isCardDay(day)).toBe(false)
  })
  it('recusa fechamento e vencimento no mesmo dia', () => {
    expect(isCardCycle({ closingDay: 10, dueDay: 10 })).toBe(false)
    expect(() => statementOf('2026-12-01', { closingDay: 10, dueDay: 10 })).toThrow(RangeError)
  })
})

describe('statementOf', () => {
  it('compra antes do fechamento cai na fatura do mês', () => {
    expect(statementOf('2026-12-02', SAME_MONTH)).toEqual({
      month: '2026-12',
      opensOn: '2026-11-03',
      closesOn: '2026-12-03',
      dueOn: '2026-12-10',
    })
  })

  it('compra no dia do fechamento vai para a fatura seguinte', () => {
    expect(statementOf('2026-12-03', SAME_MONTH).month).toBe('2027-01')
    expect(statementOf('2026-12-03', SAME_MONTH).opensOn).toBe('2026-12-03')
  })

  it('vencimento no mês seguinte ao fechamento dá nome à fatura', () => {
    expect(statementOf('2026-12-24', NEXT_MONTH)).toEqual({
      month: '2027-01',
      opensOn: '2026-11-25',
      closesOn: '2026-12-25',
      dueOn: '2027-01-05',
    })
    expect(statementOf('2026-12-25', NEXT_MONTH).month).toBe('2027-02')
  })

  it('vira o ano: compra de 31/12 depois do fechamento é de janeiro ou fevereiro', () => {
    expect(statementOf('2026-12-31', SAME_MONTH).month).toBe('2027-01')
    expect(statementOf('2026-12-31', NEXT_MONTH).month).toBe('2027-02')
  })

  it('fechamento no dia 31 cai no último dia de fevereiro', () => {
    const cycle = { closingDay: 31, dueDay: 8 }
    expect(statementOf('2027-02-27', cycle).closesOn).toBe('2027-02-28')
    expect(statementOf('2027-02-27', cycle).month).toBe('2027-03')
    // 28/02 já é o fechamento: vai para a fatura seguinte.
    expect(statementOf('2027-02-28', cycle).month).toBe('2027-04')
    expect(statementOf('2027-02-28', cycle).opensOn).toBe('2027-02-28')
    // Em ano bissexto, o fechamento é 29/02.
    expect(statementOf('2028-02-28', cycle).closesOn).toBe('2028-02-29')
  })

  it('compra às 23h59 em Belém é do dia de Belém (em UTC já é o dia seguinte)', () => {
    // 02:59 UTC de 03/12 = 23:59 de 02/12 em Belém.
    const date = toLocalDate(new Date('2026-12-03T02:59:00Z'))
    expect(date).toBe('2026-12-02')
    expect(statementOf(date, SAME_MONTH).month).toBe('2026-12')
  })
})

describe('statementPeriod', () => {
  it('é o inverso de statementOf', () => {
    for (const cycle of [SAME_MONTH, NEXT_MONTH, { closingDay: 31, dueDay: 8 }]) {
      for (const date of ['2026-12-01', '2027-02-28', '2027-03-31', '2028-02-29']) {
        const period = statementOf(date, cycle)
        expect(statementPeriod(period.month, cycle)).toEqual(period)
        expect(date >= period.opensOn && date < period.closesOn).toBe(true)
      }
    }
  })

  it('vencimento dia 31 em mês de 30 dias cai no dia 30', () => {
    expect(statementPeriod('2027-04', { closingDay: 20, dueDay: 31 }).dueOn).toBe('2027-04-30')
  })
})
