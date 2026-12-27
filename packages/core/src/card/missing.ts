/**
 * Parcelas que o banco ainda não trouxe (ADR 0035): a fatura automática grava
 * só a parcela que já caiu, então "3 de 10" quer dizer que faltam 7. Serve aos
 * painéis e ao "Cabe no bolso?", para os dois contarem o mesmo compromisso.
 */
import { shiftMonth, type YearMonth } from '../ledger/month.ts'
import type { Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'
import { addMonthsClamped, statementOf, statementPeriod, type CardCycle } from './cycle.ts'

/** O mínimo de um lançamento do cartão para saber o que falta. */
export interface InstallmentEntry {
  occurredOn: LocalDate
  amountCents: Cents
  transferId: string | null
  installmentGroupId: string | null
  /** Qual parcela é (3 de 10 = 3); ausente ou null = não se sabe. */
  installmentNumber?: number | null
  installmentCount?: number | null
  /**
   * Veio do banco. false = a compra foi lançada à mão, com todas as parcelas
   * de uma vez: a que falta foi apagada (antecipou, cancelou) e não volta.
   */
  imported?: boolean
}

export interface MissingInstallment {
  groupId: string
  /** Quando a parcela deve cair: a data da parcela k mais (j − k) meses. */
  on: LocalDate
  month: YearMonth
  opensOn: LocalDate
  closesOn: LocalDate
  /** Positivo: quanto vai cair. */
  cents: Cents
}

/**
 * Num grupo cuja maior parcela gravada é a k de N, as parcelas k+1 a N caem
 * nas faturas seguintes, com o valor da parcela k (ADR 0015: uma parcela por
 * fatura).
 */
export function missingInstallmentsOf(
  entries: readonly InstallmentEntry[],
  cycle: CardCycle,
): MissingInstallment[] {
  const byHand = new Set<string>()
  const fromBank = new Set<string>()
  const last = new Map<
    string,
    { entry: InstallmentEntry; groupId: string; number: number; count: number }
  >()
  for (const entry of entries) {
    const groupId = entry.installmentGroupId
    if (groupId === null || entry.transferId !== null) continue
    if (entry.imported === false) byHand.add(groupId)
    else fromBank.add(groupId)
    const number = entry.installmentNumber ?? null
    const count = entry.installmentCount ?? null
    if (number === null || count === null) continue
    const seen = last.get(groupId)
    if (seen === undefined || seen.number < number) {
      last.set(groupId, { entry, groupId, number, count })
    }
  }
  const missing: MissingInstallment[] = []
  for (const { entry, groupId, number, count } of last.values()) {
    if (entry.amountCents >= 0) continue
    if (byHand.has(groupId) && !fromBank.has(groupId)) continue
    const base = statementOf(entry.occurredOn, cycle).month
    for (let k = number + 1; k <= count; k++) {
      const period = statementPeriod(shiftMonth(base, k - number), cycle)
      // A data fica dentro do período da fatura em que a parcela cai, para
      // a data e a fatura nunca discordarem (mês curto, fechamento no fim).
      const on = addMonthsClamped(entry.occurredOn, k - number)
      const closingEve = addDays(period.closesOn, -1)
      missing.push({
        groupId,
        on: on < period.opensOn ? period.opensOn : on > closingEve ? closingEve : on,
        month: period.month,
        opensOn: period.opensOn,
        closesOn: period.closesOn,
        cents: -entry.amountCents,
      })
    }
  }
  return missing
}
