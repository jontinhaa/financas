import { describe, expect, it } from 'vitest'

import { parseCsvAmount, parseOfxAmount } from './amount.ts'

describe('parseOfxAmount', () => {
  it.each([
    ['-32.50', -3250],
    ['-32,50', -3250],
    ['3500,00', 350000],
    ['+150.00', 15000],
    ['-89.9', -8990],
    ['10', 1000],
    ['-32.500', -3250],
    ['0.00', 0],
  ])('%s → %d', (text, cents) => {
    expect(parseOfxAmount(text)).toBe(cents)
  })

  it.each(['-32.505', '1.234,56', 'abc', '', '--1', '1e3', '12.'])('recusa %s', (text) => {
    expect(parseOfxAmount(text)).toBeNull()
  })

  it('recusa número que não cabe em centavos inteiros seguros', () => {
    expect(parseOfxAmount('99999999999999999999.00')).toBeNull()
  })
})

describe('parseCsvAmount', () => {
  it.each([
    ['-32,50', -3250],
    ['1.234,56', 123456],
    ['-1.234,56', -123456],
    ['+500,00', 50000],
    ['R$ -10,00', -1000],
    ['3500,00', 350000],
  ])('%s → %d', (text, cents) => {
    expect(parseCsvAmount(text)).toBe(cents)
  })

  it.each(['', 'abc', '1,234.56'])('recusa %s', (text) => {
    expect(parseCsvAmount(text)).toBeNull()
  })
})
