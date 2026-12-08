/**
 * Valores de extrato em centavos, sem ponto flutuante: os dígitos são lidos
 * como texto, como em parseBRL.
 */
import { parseBRL, type Cents } from '../money.ts'

const OFX_AMOUNT = /^([+-]?)(\d+)(?:[.,](\d+))?$/

/**
 * Valor do `<TRNAMT>` do OFX. A especificação usa ponto decimal, mas o Itaú
 * manda vírgula; OFX não tem separador de milhar, então o único separador é
 * sempre o decimal. Casas além da segunda só são aceitas se forem zeros
 * ("-32.500"); "-32.505" seria fração de centavo e é recusado.
 */
export function parseOfxAmount(input: string): Cents | null {
  const match = OFX_AMOUNT.exec(input.trim())
  if (!match) return null
  const [, sign = '', integer = '', fraction = ''] = match
  if (/[^0]/.test(fraction.slice(2))) return null
  const cents = Number(integer + fraction.slice(0, 2).padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) return null
  if (cents === 0) return 0
  return sign === '-' ? -cents : cents
}

/**
 * Valor de uma célula de CSV de banco brasileiro: "-32,50", "1.234,56",
 * "R$ -1.234,56", "+500,00". Usa a mesma leitura do valor digitado (parseBRL),
 * que trata vírgula como decimal e ponto como milhar.
 */
export function parseCsvAmount(input: string): Cents | null {
  const text = input.trim().replace(/^\+/, '')
  return parseBRL(text)
}
