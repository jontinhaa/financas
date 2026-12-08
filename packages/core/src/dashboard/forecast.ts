/**
 * Previsão do saldo no fim do mês (ADR 0016), para as contas que não são
 * cartão:
 *
 *   saldo de hoje
 *   − o que falta pagar das faturas que vencem até o fim do mês
 *   − o gasto fora do cartão que ainda deve vir
 *   + a receita que ainda deve entrar
 *
 * "Ainda deve vir" é o que falta para o mês chegar à média dos meses
 * anteriores (nunca negativo). Gasto no cartão não entra aqui: ele chega ao
 * saldo pela fatura.
 */
import { lastDayOf } from '../card/cycle.ts'
import { cardStatements, type CardStatementInput } from '../card/statement.ts'
import type { YearMonth } from '../ledger/month.ts'
import { assertCents, sumCents, type Cents } from '../money.ts'
import { averageCents, totalsOf, type Flow } from './flows.ts'
import type { MonthFlows } from './pace.ts'

/**
 * O que falta pagar das faturas que vencem até o fim do mês, as vencidas
 * incluídas. Fatura que ainda nem abriu (parcela futura) fica de fora.
 */
export function cardDueUntilMonthEnd(
  month: YearMonth,
  cards: readonly CardStatementInput[],
): Cents {
  const monthEnd = `${month}-${String(lastDayOf(month)).padStart(2, '0')}`
  const due: Cents[] = []
  for (const card of cards) {
    for (const statement of cardStatements(card)) {
      if (statement.status === 'future' || statement.dueOn > monthEnd) continue
      due.push(statement.remainingCents)
    }
  }
  return sumCents(due)
}

export interface MonthForecast {
  /** Saldo previsto no fim do mês nas contas que não são cartão. */
  forecastCents: Cents
  cashBalanceCents: Cents
  cardDueCents: Cents
  /** Gasto fora do cartão que ainda deve vir. */
  expectedSpendingCents: Cents
  /** Receita que ainda deve entrar. */
  expectedIncomeCents: Cents
  /** Quantos meses entraram na média (zero = sem histórico, só saldo e faturas). */
  historyMonths: number
}

export function monthForecast({
  cashBalanceCents,
  cardDueCents,
  flows,
  history,
  cardAccountIds,
}: {
  cashBalanceCents: Cents
  cardDueCents: Cents
  /** Fluxos do mês atual. */
  flows: readonly Flow[]
  /** Meses anteriores que entram na média. */
  history: readonly MonthFlows[]
  cardAccountIds: ReadonlySet<string>
}): MonthForecast {
  assertCents(cashBalanceCents, 'saldo')
  assertCents(cardDueCents, 'fatura')
  // Estorno no cartão também fica de fora: abate a fatura, não entra no saldo.
  const outsideCard = (list: readonly Flow[]) =>
    list.filter((f) => !cardAccountIds.has(f.accountId))

  const now = totalsOf(outsideCard(flows))
  const past = history.map((h) => totalsOf(outsideCard(h.flows)))
  const expectedSpendingCents = Math.max(
    sumCents([averageCents(past.map((p) => p.spentCents)), -now.spentCents]),
    0,
  )
  const expectedIncomeCents = Math.max(
    sumCents([averageCents(past.map((p) => p.incomeCents)), -now.incomeCents]),
    0,
  )
  return {
    forecastCents: sumCents([
      cashBalanceCents,
      -cardDueCents,
      -expectedSpendingCents,
      expectedIncomeCents,
    ]),
    cashBalanceCents,
    cardDueCents,
    expectedSpendingCents,
    expectedIncomeCents,
    historyMonths: history.length,
  }
}
