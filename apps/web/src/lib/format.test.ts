import { describe, expect, it } from 'vitest'
import { formatBRL } from './format.ts'

// Intl usa espaço não separável entre "R$" e o número
const normalize = (text: string): string => text.replace(/\s/g, ' ')

describe('formatBRL', () => {
  it.each([
    [0, 'R$ 0,00'],
    [1, 'R$ 0,01'],
    [3250, 'R$ 32,50'],
    [123456, 'R$ 1.234,56'],
    [-1000, '-R$ 10,00'],
  ])('%i centavos → %s', (cents, expected) => {
    expect(normalize(formatBRL(cents))).toBe(expected)
  })

  it('recusa valor que não é centavo inteiro', () => {
    expect(() => formatBRL(10.5)).toThrow(TypeError)
  })
})
