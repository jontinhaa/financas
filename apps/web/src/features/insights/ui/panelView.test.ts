import { describe, expect, it } from 'vitest'

import {
  capitalize,
  colorsFor,
  formatRate,
  onWeekday,
  percentOf,
  periodLabel,
  rateToInput,
  validCustom,
} from './panelView.ts'

describe('textos dos painéis', () => {
  it('taxa em pontos-base vira porcentagem com vírgula', () => {
    expect(formatRate(1450)).toBe('14,50%')
    expect(rateToInput(1450)).toBe('14,50')
  })

  it('usa o artigo certo para o dia da semana', () => {
    expect(onWeekday(0)).toBe('no domingo')
    expect(onWeekday(6)).toBe('no sábado')
    expect(onWeekday(3)).toBe('na quarta')
  })

  it('porcentagem sem dividir por zero', () => {
    expect(percentOf(1, 4)).toBe(25)
    expect(percentOf(5, 0)).toBe(0)
  })

  it('o rótulo do período', () => {
    expect(periodLabel({ preset: 'month' })).toBe('Este mês')
    expect(periodLabel({ preset: 'custom', from: '2026-01-05', to: '2026-02-10' })).toBe(
      '05/01/2026 a 10/02/2026',
    )
    expect(capitalize('dezembro')).toBe('Dezembro')
  })

  it('o intervalo só vale em ordem e até hoje', () => {
    expect(validCustom('2026-01-01', '2026-02-01', '2026-12-17')).toBe(true)
    expect(validCustom('2026-02-01', '2026-01-01', '2026-12-17')).toBe(false)
    expect(validCustom('2026-01-01', '2027-01-01', '2026-12-17')).toBe(false)
    expect(validCustom('', '2026-01-01', '2026-12-17')).toBe(false)
  })

  it('a cor da categoria não muda com o período; quem não tem cor pega uma livre', () => {
    const fixed = new Map<string | null, string>([
      ['a', 'var(--chart-1)'],
      ['b', 'var(--chart-2)'],
    ])
    const [b, z] = colorsFor(fixed, ['b', 'z'])
    expect(b).toBe('var(--chart-2)')
    expect(z).toMatch(/^var\(--chart-\d\)$/)
    expect(z).not.toBe(b)
  })
})
