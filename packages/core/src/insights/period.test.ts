import { describe, expect, it } from 'vitest'

import { inPeriod, periodDays, previousPeriod, resolvePeriod, weekdayOf } from './period.ts'

describe('resolvePeriod', () => {
  it('semana começa na segunda-feira', () => {
    // 17/12/2026 é quinta-feira.
    expect(resolvePeriod('week', '2026-12-17', null)).toEqual({
      from: '2026-12-14',
      to: '2026-12-17',
    })
  })

  it('no domingo, a semana volta até a segunda anterior', () => {
    expect(resolvePeriod('week', '2026-12-20', null)).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    })
  })

  it('semana que atravessa o ano', () => {
    // 01/01/2027 é sexta-feira.
    expect(resolvePeriod('week', '2027-01-01', null)).toEqual({
      from: '2026-12-28',
      to: '2027-01-01',
    })
  })

  it('mês e ano começam no dia 1', () => {
    expect(resolvePeriod('month', '2026-12-17', null)).toEqual({
      from: '2026-12-01',
      to: '2026-12-17',
    })
    expect(resolvePeriod('year', '2026-12-17', null)).toEqual({
      from: '2026-01-01',
      to: '2026-12-17',
    })
  })

  it('tudo começa no primeiro lançamento, ou hoje sem nenhum', () => {
    expect(resolvePeriod('all', '2026-12-17', '2024-12-18')).toEqual({
      from: '2024-12-18',
      to: '2026-12-17',
    })
    expect(resolvePeriod('all', '2026-12-17', null)).toEqual({
      from: '2026-12-17',
      to: '2026-12-17',
    })
  })

  it('personalizado exige as datas e a ordem', () => {
    const custom = { from: '2026-02-01', to: '2026-02-28' }
    expect(resolvePeriod('custom', '2026-12-17', null, custom)).toEqual(custom)
    expect(() => resolvePeriod('custom', '2026-12-17', null)).toThrow(RangeError)
    expect(() =>
      resolvePeriod('custom', '2026-12-17', null, { from: '2026-03-01', to: '2026-02-01' }),
    ).toThrow(RangeError)
  })

  it('recusa data inválida', () => {
    expect(() => resolvePeriod('month', '2026-02-30', null)).toThrow(RangeError)
  })
})

describe('previousPeriod', () => {
  it('mesmo tamanho, terminando na véspera', () => {
    expect(previousPeriod({ from: '2026-12-01', to: '2026-12-17' })).toEqual({
      from: '2026-11-14',
      to: '2026-11-30',
    })
  })

  it('atravessa o 29 de fevereiro', () => {
    expect(previousPeriod({ from: '2028-03-01', to: '2028-03-02' })).toEqual({
      from: '2028-02-28',
      to: '2028-02-29',
    })
  })
})

describe('auxiliares', () => {
  it('conta os dias das duas pontas', () => {
    expect(periodDays({ from: '2026-12-17', to: '2026-12-17' })).toBe(1)
    expect(periodDays({ from: '2024-01-01', to: '2024-12-31' })).toBe(366)
  })

  it('dia da semana e pertença', () => {
    expect(weekdayOf('2026-12-17')).toBe(4)
    expect(inPeriod('2026-12-01', { from: '2026-12-01', to: '2026-12-17' })).toBe(true)
    expect(inPeriod('2026-12-18', { from: '2026-12-01', to: '2026-12-17' })).toBe(false)
  })
})
