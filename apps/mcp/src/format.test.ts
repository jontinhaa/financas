import { describe, expect, it } from 'vitest'

import { formatBRL, formatDate, formatMonth, percentOf } from './format.ts'

describe('formatação', () => {
  it('formata centavos em reais sem float', () => {
    expect(formatBRL(0)).toBe('R$ 0,00')
    expect(formatBRL(5)).toBe('R$ 0,05')
    expect(formatBRL(-3200)).toBe('-R$ 32,00')
    expect(formatBRL(123456789)).toBe('R$ 1.234.567,89')
  })

  it('recusa valor que não é centavo inteiro', () => {
    expect(() => formatBRL(1.5)).toThrow()
  })

  it('formata data e mês em pt-BR', () => {
    expect(formatDate('2026-12-05')).toBe('05/12/2026')
    expect(formatMonth('2026-03')).toBe('março de 2026')
  })

  it('porcentagem inteira, para baixo, e zero sem total', () => {
    expect(percentOf(1, 3)).toBe(33)
    expect(percentOf(5, 0)).toBe(0)
  })
})
