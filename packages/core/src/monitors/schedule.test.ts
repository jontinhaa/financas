import { describe, expect, it } from 'vitest'

import { isScheduledDue, localClock, monitorWindow, normalizeLocalTime } from './schedule.ts'

describe('localClock', () => {
  it('usa a hora de Belém (UTC-3), inclusive na virada do dia', () => {
    expect(localClock(new Date('2026-12-08T02:30:00Z'))).toEqual({
      date: '2026-12-07',
      time: '23:30',
    })
    expect(localClock(new Date('2026-12-08T03:05:00Z'))).toEqual({
      date: '2026-12-08',
      time: '00:05',
    })
  })

  it('recusa data inválida', () => {
    expect(() => localClock(new Date('x'))).toThrow(RangeError)
  })
})

describe('normalizeLocalTime', () => {
  it('aceita a hora do Postgres e a curta', () => {
    expect(normalizeLocalTime('08:00:00')).toBe('08:00')
    expect(normalizeLocalTime('20:30')).toBe('20:30')
  })

  it('recusa hora fora do formato', () => {
    expect(() => normalizeLocalTime('24:00')).toThrow(RangeError)
    expect(() => normalizeLocalTime('8h')).toThrow(RangeError)
  })
})

describe('monitorWindow', () => {
  it('vai do 1º mês da média do mês fechado ao fim do mês de hoje', () => {
    expect(monitorWindow('2026-12-10')).toEqual({ from: '2026-08-01', until: '2027-01-01' })
    expect(monitorWindow('2027-02-01')).toEqual({ from: '2026-10-01', until: '2027-03-01' })
  })
})

describe('isScheduledDue', () => {
  it('fala no dia marcado depois da hora, e não antes', () => {
    expect(isScheduledDue({ date: '2026-12-16', time: '08:59' }, 16, '09:00:00')).toBe(false)
    expect(isScheduledDue({ date: '2026-12-16', time: '09:00' }, 16, '09:00:00')).toBe(true)
  })

  it('recupera uma rodada perdida por até 2 dias, a qualquer hora', () => {
    expect(isScheduledDue({ date: '2026-12-17', time: '00:10' }, 16, '09:00')).toBe(true)
    expect(isScheduledDue({ date: '2026-12-18', time: '23:50' }, 16, '09:00')).toBe(true)
    expect(isScheduledDue({ date: '2026-12-19', time: '09:00' }, 16, '09:00')).toBe(false)
    expect(isScheduledDue({ date: '2026-12-15', time: '23:59' }, 16, '09:00')).toBe(false)
  })
})
