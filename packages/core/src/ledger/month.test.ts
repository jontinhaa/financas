import { describe, expect, it } from 'vitest'

import {
  currentMonth,
  FIRST_LEDGER_MONTH,
  isLedgerMonth,
  isYearMonth,
  LAST_LEDGER_MONTH,
  monthOf,
  monthRange,
  shiftMonth,
} from './month.ts'

describe('isYearMonth', () => {
  it.each(['2026-12', '2000-01', '1000-06'])('aceita %s', (v) => {
    expect(isYearMonth(v)).toBe(true)
  })
  it.each(['2026-13', '2026-00', '2026-1', '26-12', '0999-12', '2026-12-01', ''])(
    'recusa %j',
    (v) => {
      expect(isYearMonth(v)).toBe(false)
    },
  )
})

describe('monthOf e currentMonth', () => {
  it('pega o mês da data civil', () => {
    expect(monthOf('2026-12-31')).toBe('2026-12')
  })

  it('recusa data inexistente', () => {
    expect(() => monthOf('2026-02-30')).toThrow(RangeError)
  })

  it('usa o calendário de Belém, não o UTC', () => {
    // 1º de janeiro às 01h UTC ainda é 31 de dezembro, 22h, em Belém.
    expect(currentMonth(new Date('2027-01-01T01:00:00Z'))).toBe('2026-12')
    expect(currentMonth(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01')
  })
})

describe('shiftMonth', () => {
  it('vira o ano para frente e para trás', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    expect(shiftMonth('2026-05', -17)).toBe('2024-12')
    expect(shiftMonth('2026-05', 0)).toBe('2026-05')
  })

  it('recusa deslocamento não inteiro e mês inválido', () => {
    expect(() => shiftMonth('2026-05', 0.5)).toThrow(RangeError)
    expect(() => shiftMonth('2026-13', 1)).toThrow(RangeError)
  })

  it('recusa sair da faixa de anos', () => {
    expect(() => shiftMonth('9999-12', 1)).toThrow(RangeError)
    expect(() => shiftMonth('1000-01', -1)).toThrow(RangeError)
  })
})

describe('monthRange', () => {
  it('devolve a faixa meio aberta do mês', () => {
    expect(monthRange('2026-02')).toEqual({ first: '2026-02-01', nextFirst: '2026-03-01' })
    expect(monthRange('2026-12')).toEqual({ first: '2026-12-01', nextFirst: '2027-01-01' })
  })
})

describe('isLedgerMonth', () => {
  it('vai do piso do banco (2000-01) até 9999-11', () => {
    expect(FIRST_LEDGER_MONTH).toBe('2000-01')
    expect(isLedgerMonth('2000-01')).toBe(true)
    expect(isLedgerMonth('1999-12')).toBe(false)
    expect(isLedgerMonth('1000-01')).toBe(false)
    expect(isLedgerMonth('9999-11')).toBe(true)
    expect(isLedgerMonth('9999-12')).toBe(false)
    expect(isLedgerMonth('2026-13')).toBe(false)
  })

  it('dentro da faixa, andar um mês e montar a faixa de datas nunca falham', () => {
    expect(() => shiftMonth(FIRST_LEDGER_MONTH, 1)).not.toThrow()
    expect(monthRange(LAST_LEDGER_MONTH)).toEqual({ first: '9999-11-01', nextFirst: '9999-12-01' })
  })
})
