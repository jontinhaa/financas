import { describe, expect, it } from 'vitest'

import { historyMonths, spanText } from './history.ts'

describe('historyMonths', () => {
  it('os três meses antes, sem os anteriores ao primeiro lançamento', () => {
    expect(historyMonths('2026-12', '2026-01-15')).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(historyMonths('2026-12', '2026-10-03')).toEqual(['2026-10', '2026-11'])
    expect(historyMonths('2026-12', null)).toEqual([])
  })

  it('o primeiro mês pela metade não entra na média', () => {
    expect(historyMonths('2026-12', '2026-10-20')).toEqual(['2026-11'])
  })

  it('se só existe ele, fica', () => {
    expect(historyMonths('2026-12', '2026-11-20')).toEqual(['2026-11'])
  })
})

describe('spanText', () => {
  it('diz de que meses é a média', () => {
    expect(spanText(['2026-09', '2026-10', '2026-11'])).toBe('set. a nov.')
    expect(spanText(['2026-05', '2026-06', '2026-07'])).toBe('maio a jul.')
    expect(spanText(['2026-11'])).toBe('novembro')
    expect(spanText([])).toBe('')
  })
})
