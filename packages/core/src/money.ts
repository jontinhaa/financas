/**
 * Dinheiro em centavos inteiros (ADR 0005).
 *
 * Todo valor monetário do app é um inteiro seguro em centavos. Nada aqui usa
 * ponto flutuante: a leitura de texto trabalha com os dígitos como string.
 * A formatação para "R$ 12,34" é responsabilidade da UI.
 */

/** Valor monetário em centavos. Sempre inteiro seguro (Number.isSafeInteger). */
export type Cents = number

export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function assertCents(value: unknown, label = 'valor'): asserts value is Cents {
  if (!isCents(value)) {
    throw new TypeError(`${label} precisa ser um inteiro em centavos, recebido: ${String(value)}`)
  }
}

/**
 * Soma centavos garantindo que cada passo continua um inteiro seguro. Conferir
 * só o total não basta: [MAX_SAFE_INTEGER, 2, -2] perde precisão no meio do
 * caminho e termina num valor errado que ainda parece seguro.
 */
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0
  for (const value of values) {
    assertCents(value)
    total += value
    assertCents(total, 'soma')
  }
  return total
}

/** Teto de parcelas: protege contra entrada hostil (ex.: 1e9 vindo do bot). */
export const MAX_INSTALLMENTS = 120

// "1.234,56" | "1234,56" | "1234" | "1.234" | "12,5"
// O grupo de milhar não começa com zero: "0.500" não é R$ 500,00.
const COMMA_DECIMAL = /^([1-9]\d{0,2}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/
// "1234.56" | "12.5" — ponto como decimal, comum em teclado de celular
const DOT_DECIMAL = /^(\d+)\.(\d{1,2})$/

/**
 * Lê um valor em reais digitado por uma pessoa e devolve centavos.
 *
 * Aceita "32", "32,5", "32,50", "R$ 1.234,56", "1234.56" e sinal de menos.
 * Com vírgula, a vírgula é o decimal e os pontos separam milhar.
 * Sem vírgula, um ponto seguido de 3 dígitos é milhar ("1.234" = R$ 1.234,00);
 * seguido de 1 ou 2 dígitos é decimal ("32.5" = R$ 32,50).
 * Devolve `null` quando o texto não é um valor válido (inclusive mais de 2 casas).
 */
export function parseBRL(input: string): Cents | null {
  // Sinal antes ou depois do "R$", nunca dos dois lados: "-R$ 10" e "R$ -10".
  const prefix = /^(-?)(?:R\$)?(-?)(.*)$/i.exec(input.trim().replace(/\s+/g, ''))
  if (!prefix) return null
  const [, signBefore, signAfter, text = ''] = prefix
  if (signBefore === '-' && signAfter === '-') return null
  const negative = signBefore === '-' || signAfter === '-'
  if (text === '') return null

  let integerDigits: string
  let decimalDigits: string

  const commaMatch = COMMA_DECIMAL.exec(text)
  const dotMatch = commaMatch ? null : DOT_DECIMAL.exec(text)
  if (commaMatch) {
    integerDigits = (commaMatch[1] ?? '').replaceAll('.', '')
    decimalDigits = commaMatch[2] ?? ''
  } else if (dotMatch) {
    integerDigits = dotMatch[1] ?? ''
    decimalDigits = dotMatch[2] ?? ''
  } else {
    return null
  }

  const cents = Number(integerDigits + decimalDigits.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) return null
  if (cents === 0) return 0
  return negative ? -cents : cents
}

/**
 * Divide um total em parcelas inteiras. O centavo que sobra vai para a
 * primeira parcela (ADR 0005): R$ 100,00 em 3x = 33,34 + 33,33 + 33,33.
 * Funciona também para totais negativos (estorno parcelado).
 */
export function splitInstallments(total: Cents, count: number): Cents[] {
  assertCents(total, 'total')
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_INSTALLMENTS) {
    throw new RangeError(`número de parcelas inválido: ${String(count)}`)
  }
  const sign = total < 0 ? -1 : 1
  const absolute = Math.abs(total)
  const base = Math.floor(absolute / count)
  const remainder = absolute - base * count
  return Array.from({ length: count }, (_, index) => {
    const value = index === 0 ? base + remainder : base
    return value === 0 ? 0 : sign * value
  })
}
