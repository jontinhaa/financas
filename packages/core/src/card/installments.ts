/**
 * Compra parcelada no cartão (ADR 0015): N lançamentos já criados, um por
 * fatura. O valor de cada parcela vem de splitInstallments (o centavo que
 * sobra fica na 1ª, ADR 0005) e a data é escolhida para cair na fatura certa.
 */
import { assertCents, splitInstallments, type Cents } from '../money.ts'
import { shiftMonth, type YearMonth } from '../ledger/month.ts'
import { addDays, type LocalDate } from '../time.ts'
import { addMonthsClamped, statementOf, statementPeriod, type CardCycle } from './cycle.ts'

/** Faixa aceita no app e no banco (create_installment_purchase). */
export const MIN_CARD_INSTALLMENTS = 2
export const MAX_CARD_INSTALLMENTS = 48

export interface Installment {
  /** De 1 a N. */
  number: number
  /** Negativo para compra. */
  amountCents: Cents
  occurredOn: LocalDate
  /** Mês (do vencimento) da fatura em que a parcela cai. */
  statementMonth: YearMonth
}

/**
 * Parcelas de uma compra: a 1ª na fatura da compra, cada uma das seguintes
 * na fatura do mês seguinte.
 *
 * A data é o mesmo dia da compra nos meses seguintes, ajustada para dentro do
 * período da fatura certa. Sem o ajuste, compra no dia 30 com fechamento no
 * 31 cairia em 28/02, que já é dia de fechamento, e pularia fevereiro.
 */
export function installmentSchedule({
  purchasedOn,
  totalCents,
  count,
  cycle,
}: {
  purchasedOn: LocalDate
  /** Com sinal: negativo para compra. */
  totalCents: Cents
  count: number
  cycle: CardCycle
}): Installment[] {
  assertCents(totalCents, 'total')
  if (
    !Number.isSafeInteger(count) ||
    count < MIN_CARD_INSTALLMENTS ||
    count > MAX_CARD_INSTALLMENTS
  ) {
    throw new RangeError(`número de parcelas inválido: ${String(count)}`)
  }
  if (Math.abs(totalCents) < count) {
    throw new RangeError('valor menor que um centavo por parcela')
  }

  const first = statementOf(purchasedOn, cycle).month
  return splitInstallments(totalCents, count).map((amountCents, index) => {
    const period = statementPeriod(shiftMonth(first, index), cycle)
    const lastDay = addDays(period.closesOn, -1)
    const natural = addMonthsClamped(purchasedOn, index)
    const occurredOn =
      natural < period.opensOn ? period.opensOn : natural > lastDay ? lastDay : natural
    return { number: index + 1, amountCents, occurredOn, statementMonth: period.month }
  })
}
