/**
 * Previsão do saldo no fim do mês (ADR 0016), para as contas que não são
 * cartão:
 *
 *   saldo de hoje
 *   + o que já está lançado com data futura neste mês
 *   − o que falta pagar das faturas que vencem até o fim do mês
 *   − as contas conhecidas em aberto e o ritmo do gasto fora do cartão
 *   + a receita que ainda deve entrar
 *
 * O que ainda deve sair é a mesma conta da previsão de gasto (outlook.ts, ADR
 * 0055), só com o que não passa pelo cartão: esse chega ao saldo pela fatura. A
 * receita que falta é o que falta para a média dos meses anteriores.
 */
import { lastDayOf } from '../card/cycle.ts'
import { cardStatements, openingDebt, type CardStatementInput } from '../card/statement.ts'
import type { YearMonth } from '../ledger/month.ts'
import { assertCents, sumCents, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'
import type { OpenCommitment } from './commitments.ts'
import { averageCents, totalsOf, type Flow } from './flows.ts'
import { monthOutlook, restTotal } from './outlook.ts'
import { spendingPace, type MonthFlows } from './pace.ts'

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
    // Dívida de antes do app: sem compra lançada, não está em fatura nenhuma.
    const debt = openingDebt(card)
    if (debt.dueOn <= monthEnd) due.push(debt.cents)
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
  /** Já lançado para depois de hoje, até o fim do mês, fora do cartão (com sinal). */
  scheduledCents: Cents
  /** Gasto fora do cartão que ainda deve vir: contas em aberto e ritmo. */
  expectedSpendingCents: Cents
  /** Receita que ainda deve entrar. */
  expectedIncomeCents: Cents
  /** Quantos meses entraram na média (zero = sem histórico, só saldo e faturas). */
  historyMonths: number
}

export function monthForecast({
  month,
  today,
  open = [],
  cashBalanceCents,
  cardDueCents,
  scheduledCents = 0,
  flows,
  history,
  cardAccountIds,
}: {
  month: YearMonth
  today: LocalDate
  /** As contas em aberto do mês (MonthCommitments). */
  open?: readonly OpenCommitment[]
  cashBalanceCents: Cents
  cardDueCents: Cents
  scheduledCents?: Cents
  /** Fluxos do mês atual, os já lançados para depois de hoje incluídos. */
  flows: readonly Flow[]
  /** Meses anteriores que entram na média. */
  history: readonly MonthFlows[]
  cardAccountIds: ReadonlySet<string>
}): MonthForecast {
  assertCents(cashBalanceCents, 'saldo')
  assertCents(cardDueCents, 'fatura')
  assertCents(scheduledCents, 'agendado')
  // Estorno no cartão também fica de fora: abate a fatura, não entra no saldo.
  const outsideCard = (list: readonly Flow[]) =>
    list.filter((f) => !cardAccountIds.has(f.accountId))

  const now = totalsOf(outsideCard(flows))
  const past = history.map((h) => totalsOf(outsideCard(h.flows)))
  const { rest } = monthOutlook(
    spendingPace({
      month,
      today,
      flows: outsideCard(flows),
      history: history.map((h) => ({
        month: h.month,
        flows: outsideCard(h.flows),
        ...(h.rhythm !== undefined && { rhythm: outsideCard(h.rhythm) }),
      })),
      open: open.filter((o) => o.accountId === null || !cardAccountIds.has(o.accountId)),
    }),
  )
  // O marcado já vem em `scheduledCents`, com as entradas e as transferências.
  const expectedSpendingCents = restTotal({ ...rest, scheduledCents: 0 })
  const expectedIncomeCents = Math.max(
    sumCents([averageCents(past.map((p) => p.incomeCents)), -now.incomeCents]),
    0,
  )
  return {
    forecastCents: sumCents([
      cashBalanceCents,
      scheduledCents,
      -cardDueCents,
      -expectedSpendingCents,
      expectedIncomeCents,
    ]),
    cashBalanceCents,
    cardDueCents,
    scheduledCents,
    expectedSpendingCents,
    expectedIncomeCents,
    historyMonths: history.length,
  }
}
