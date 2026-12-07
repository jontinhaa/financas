import { describe, expect, it } from 'vitest'
import {
  assertCents,
  isCents,
  MAX_INSTALLMENTS,
  parseBRL,
  splitInstallments,
  sumCents,
} from './money.ts'

describe('parseBRL', () => {
  it.each([
    ['32', 3200],
    ['32,5', 3250],
    ['32,50', 3250],
    ['0,01', 1],
    ['0,00', 0],
    ['1.234,56', 123456],
    ['1.234', 123400],
    ['1.234.567,89', 123456789],
    ['1234,56', 123456],
    ['32.5', 3250],
    ['32.50', 3250],
    ['R$ 12,34', 1234],
    ['r$12', 1200],
    ['  45,9  ', 4590],
    ['-10,00', -1000],
    ['R$ -10', -1000],
    ['-R$ 10', -1000],
  ])('lê %j como %i centavos', (input, expected) => {
    expect(parseBRL(input)).toBe(expected)
  })

  it.each([
    '',
    'abc',
    'R$',
    '12,345',
    '1.2345',
    '12.345,6789',
    '1,234.56',
    '12,',
    ',50',
    '--5',
    '1e3',
    '0.500',
    '00.500',
    '99999999999999999999',
  ])('rejeita %j', (input) => {
    expect(parseBRL(input)).toBeNull()
  })

  it('nunca devolve -0', () => {
    expect(Object.is(parseBRL('-0,00'), 0)).toBe(true)
  })

  it('evita o erro clássico de ponto flutuante', () => {
    // 0,1 + 0,2 em float dá 0,30000000000000004; em centavos é exato
    const total = sumCents([parseBRL('0,10') ?? 0, parseBRL('0,20') ?? 0])
    expect(total).toBe(30)
  })
})

describe('splitInstallments', () => {
  it('joga o centavo que sobra na primeira parcela', () => {
    expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333])
  })

  it('divide sem resto igualmente', () => {
    expect(splitInstallments(12000, 4)).toEqual([3000, 3000, 3000, 3000])
  })

  it('soma das parcelas sempre fecha com o total', () => {
    for (const [total, count] of [
      [1, 12],
      [99999, 7],
      [123456789, 24],
      [-10000, 3],
    ] as const) {
      const parts = splitInstallments(total, count)
      expect(parts).toHaveLength(count)
      expect(sumCents(parts)).toBe(total)
    }
  })

  it('trata estorno parcelado (total negativo)', () => {
    expect(splitInstallments(-10000, 3)).toEqual([-3334, -3333, -3333])
  })

  it('parcela única devolve o próprio total', () => {
    expect(splitInstallments(4590, 1)).toEqual([4590])
  })

  it('recusa total em float e número de parcelas inválido', () => {
    expect(() => splitInstallments(10.5, 2)).toThrow(TypeError)
    expect(() => splitInstallments(1000, 0)).toThrow(RangeError)
    expect(() => splitInstallments(1000, 1.5)).toThrow(RangeError)
  })

  it('aceita até o teto de parcelas e recusa acima dele', () => {
    expect(splitInstallments(12000, MAX_INSTALLMENTS)).toHaveLength(MAX_INSTALLMENTS)
    expect(() => splitInstallments(12000, MAX_INSTALLMENTS + 1)).toThrow(RangeError)
    expect(() => splitInstallments(100, 1_000_000_000)).toThrow(RangeError)
  })
})

describe('validação de centavos', () => {
  it('aceita só inteiros seguros', () => {
    expect(isCents(100)).toBe(true)
    expect(isCents(-100)).toBe(true)
    expect(isCents(0.5)).toBe(false)
    expect(isCents(Number.NaN)).toBe(false)
    expect(isCents(Number.MAX_SAFE_INTEGER + 1)).toBe(false)
    expect(isCents('100')).toBe(false)
  })

  it('assertCents explica o erro', () => {
    expect(() => {
      assertCents(1.5, 'preço')
    }).toThrow('preço precisa ser um inteiro em centavos')
  })

  it('sumCents recusa estouro do inteiro seguro', () => {
    expect(() => sumCents([Number.MAX_SAFE_INTEGER, 1])).toThrow(TypeError)
  })

  it('sumCents recusa estouro no meio da soma, mesmo que o total volte ao limite', () => {
    expect(() => sumCents([Number.MAX_SAFE_INTEGER, 2, -2])).toThrow(TypeError)
  })
})
