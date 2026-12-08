import { describe, expect, it } from 'vitest'

import {
  centsToInput,
  formatBRL,
  formatDateTime,
  formatDay,
  formatMonth,
  formatNumericDay,
  formatShortDay,
  formatSignedBRL,
} from './format.ts'

// Intl usa espaço não separável entre "R$" e o número
const normalize = (text: string): string => text.replace(/\s/g, ' ')

describe('formatBRL', () => {
  it.each([
    [0, 'R$ 0,00'],
    [1, 'R$ 0,01'],
    [3250, 'R$ 32,50'],
    [123456, 'R$ 1.234,56'],
    [-1000, '−R$ 10,00'],
    [-1, '−R$ 0,01'],
  ])('%i centavos → %s', (cents, expected) => {
    expect(normalize(formatBRL(cents))).toBe(expected)
  })

  it('recusa valor que não é centavo inteiro', () => {
    expect(() => formatBRL(10.5)).toThrow(TypeError)
  })
})

describe('formatSignedBRL', () => {
  it.each([
    [3250, '+R$ 32,50'],
    [-3250, '\u2212R$ 32,50'],
    [0, 'R$ 0,00'],
  ])('%i centavos → %s', (cents, expected) => {
    expect(normalize(formatSignedBRL(cents))).toBe(expected)
  })
})

describe('centsToInput', () => {
  it.each([
    [123456, '1234,56'],
    [5, '0,05'],
    [-500, '-5,00'],
    [0, '0,00'],
    [100_000_000_000, '1000000000,00'],
  ])('%i → %s', (cents, expected) => {
    expect(centsToInput(cents)).toBe(expected)
  })
})

describe('datas civis', () => {
  it('formata o dia sem deslocar pelo fuso', () => {
    expect(formatDay('2026-12-07')).toBe('segunda-feira, 7 de dezembro')
    expect(normalize(formatShortDay('2026-12-07'))).toBe('07 de dez.')
  })

  it('formata a data com números, sem o fuso mexer no dia', () => {
    expect(formatNumericDay('2026-12-07')).toBe('07/12/2026')
    expect(formatNumericDay('2026-01-01')).toBe('01/01/2026')
  })

  it('formata o mês', () => {
    expect(formatMonth('2026-12')).toBe('dezembro de 2026')
  })

  it('recusa data e mês inválidos', () => {
    expect(() => formatDay('2026-02-30')).toThrow(RangeError)
    expect(() => formatMonth('2026-13')).toThrow(RangeError)
  })
})

describe('formatDateTime', () => {
  it('mostra o instante na hora de Belém, mesmo virando o dia em UTC', () => {
    expect(normalize(formatDateTime('2026-12-08T13:15:00Z'))).toBe('8 de dez., 10:15')
    expect(normalize(formatDateTime('2026-12-09T02:30:00Z'))).toBe('8 de dez., 23:30')
  })

  it('recusa instante inválido', () => {
    expect(() => formatDateTime('ontem')).toThrow(RangeError)
  })
})
