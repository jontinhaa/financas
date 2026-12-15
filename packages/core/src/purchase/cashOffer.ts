/**
 * À vista com desconto ou parcelado "sem juros"? (ADR 0026)
 *
 * Dinheiro em centavos inteiros (regra 1). A taxa mensal embutida no
 * parcelado é uma taxa, não dinheiro: a busca usa ponto flutuante, mas o
 * resultado volta em pontos-base inteiros (1% = 100).
 */
import { assertCents, sumCents, type Cents } from '../money.ts'
import { MAX_SIMULATED_INSTALLMENTS } from './simulate.ts'

/** Preço à vista com desconto em pontos-base (8% = 800), arredondado meio para cima. */
export function cashWithDiscount(totalCents: Cents, discountBp: number): Cents {
  assertCents(totalCents, 'total')
  if (!Number.isSafeInteger(discountBp) || discountBp < 0 || discountBp > 10000) {
    throw new RangeError(`desconto inválido: ${String(discountBp)}`)
  }
  // total × (10000 − bp) / 10000, arredondando meio para cima sem float.
  return Math.floor((totalCents * (10000 - discountBp) + 5000) / 10000)
}

export interface CashOffer {
  /** Quanto o à vista economiza (zero ou mais). */
  savingCents: Cents
  /** A economia em pontos-base do total parcelado (800 = 8%). */
  savingBp: number
  /**
   * Juros ao mês que o parcelado embute em relação ao à vista, em pontos-base
   * (180 = 1,8% ao mês). Zero quando o à vista não é mais barato.
   */
  monthlyRateBp: number
}

/**
 * Taxa r tal que o à vista hoje vale o mesmo que N parcelas iguais, a
 * primeira daqui a um mês: à vista = Σ parcela / (1 + r)^k, k = 1..N.
 */
function impliedMonthlyRate(cashCents: Cents, installmentCents: Cents, count: number): number {
  const presentValue = (rate: number) => {
    let total = 0
    for (let k = 1; k <= count; k++) total += installmentCents / (1 + rate) ** k
    return total
  }
  let low = 0
  let high = 1
  for (let step = 0; step < 100; step++) {
    const mid = (low + high) / 2
    if (presentValue(mid) > cashCents) low = mid
    else high = mid
  }
  return (low + high) / 2
}

export function compareCashOffer({
  installmentTotalCents,
  installments,
  cashCents,
}: {
  /** Total do parcelado (positivo). */
  installmentTotalCents: Cents
  installments: number
  /** Preço à vista (positivo). */
  cashCents: Cents
}): CashOffer {
  assertCents(installmentTotalCents, 'total parcelado')
  assertCents(cashCents, 'à vista')
  if (installmentTotalCents <= 0 || cashCents <= 0) {
    throw new RangeError('os valores precisam ser positivos')
  }
  if (
    !Number.isSafeInteger(installments) ||
    installments < 2 ||
    installments > MAX_SIMULATED_INSTALLMENTS
  ) {
    throw new RangeError(`número de parcelas inválido: ${String(installments)}`)
  }
  const savingCents = Math.max(sumCents([installmentTotalCents, -cashCents]), 0)
  if (savingCents === 0) return { savingCents: 0, savingBp: 0, monthlyRateBp: 0 }
  const savingBp = Math.round((savingCents * 10000) / installmentTotalCents)
  // Parcela média: o centavo que sobra na 1ª não muda a taxa de forma visível.
  const rate = impliedMonthlyRate(cashCents, installmentTotalCents / installments, installments)
  return { savingCents, savingBp, monthlyRateBp: Math.round(rate * 10000) }
}
