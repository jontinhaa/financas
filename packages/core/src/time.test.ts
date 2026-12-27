import { describe, expect, it } from 'vitest'
import { addDays, APP_TIME_ZONE, instantAt, isLocalDate, toLocalDate } from './time.ts'

describe('toLocalDate', () => {
  it('usa o fuso de Belém', () => {
    expect(APP_TIME_ZONE).toBe('America/Belem')
  })

  it('compra às 23h30 em Belém continua no mesmo dia (já é dia seguinte em UTC)', () => {
    // 2026-12-08 02:30 UTC = 2026-12-07 23:30 em Belém (UTC-3)
    expect(toLocalDate(new Date('2026-12-08T02:30:00Z'))).toBe('2026-12-07')
  })

  it('meia-noite em Belém já é o dia novo', () => {
    // 2026-12-08 03:00 UTC = 2026-12-08 00:00 em Belém
    expect(toLocalDate(new Date('2026-12-08T03:00:00Z'))).toBe('2026-12-08')
  })

  it('virada de ano', () => {
    expect(toLocalDate(new Date('2027-01-01T02:59:59Z'))).toBe('2026-12-31')
  })

  it('recusa data inválida', () => {
    expect(() => toLocalDate(new Date('não é data'))).toThrow(RangeError)
  })
})

describe('isLocalDate', () => {
  it.each(['2026-12-07', '2028-02-29', '2026-01-31'])('aceita %s', (value) => {
    expect(isLocalDate(value)).toBe(true)
  })

  it.each([
    '2026-02-29',
    '2026-02-30',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    '07/12/2026',
    '',
    '0026-01-01',
    '0000-02-29',
  ])('rejeita %j', (value) => {
    expect(isLocalDate(value)).toBe(false)
  })
})

describe('addDays', () => {
  it.each([
    ['2026-12-30', 3, '2027-01-02'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-03-01', -1, '2028-02-29'],
    ['2026-11-05', 0, '2026-11-05'],
  ])('%s %+d = %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected)
  })

  it('recusa data inválida e dias fracionados', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError)
    expect(() => addDays('2026-02-01', 1.5)).toThrow(RangeError)
  })
})

describe('instantAt', () => {
  it('a hora cheia de Belém, e o dia que volta é o mesmo', () => {
    expect(instantAt('2026-12-31', 22).toISOString()).toBe('2027-01-01T01:00:00.000Z')
    expect(toLocalDate(instantAt('2026-12-31', 22))).toBe('2026-12-31')
    expect(toLocalDate(instantAt('2026-07-01', 0))).toBe('2026-07-01')
    expect(() => instantAt('2026-02-30', 9)).toThrow(RangeError)
    expect(() => instantAt('2026-02-20', 24)).toThrow(RangeError)
  })
})
