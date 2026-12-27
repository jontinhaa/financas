/**
 * Linha de ritmo (ADR 0016): gasto acumulado do mês, dia a dia, ao lado do
 * acumulado médio dos meses anteriores no mesmo dia. Mostra se o mês está
 * gastando mais rápido ou mais devagar que o normal.
 */
import { lastDayOf } from '../card/cycle.ts'
import { monthOf, type YearMonth } from '../ledger/month.ts'
import { assertCents, sumCents, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'
import { averageCents, type Flow } from './flows.ts'

export interface MonthFlows {
  month: YearMonth
  flows: readonly Flow[]
  /** Sem as contas conhecidas nem as parcelas (committedRowIds); sem isto, vale tudo. */
  rhythm?: readonly Flow[]
}

export interface PacePoint {
  day: number
  /** Gasto acumulado do mês até este dia; null nos dias que ainda não chegaram. */
  currentCents: Cents | null
  /** Gasto acumulado contando o que já está lançado com data futura (parcela, conta marcada). */
  knownCents: Cents
  /** Acumulado médio dos meses anteriores neste dia; null sem histórico. */
  averageCents: Cents | null
  /** O mesmo, só com o gasto que varia; null sem histórico. */
  rhythmCents: Cents | null
  /** Contas conhecidas que ainda saem até este dia e não estão lançadas. */
  openCents: Cents
}

/** Gasto acumulado de cada dia do mês (índice 0 = dia 1). */
function cumulativeByDay(month: YearMonth, flows: readonly Flow[]): Cents[] {
  const days = lastDayOf(month)
  const perDay: Cents[] = Array.from({ length: days }, () => 0)
  for (const flow of flows) {
    if (flow.kind !== 'expense' || monthOf(flow.occurredOn) !== month) continue
    assertCents(flow.cents)
    const index = Number(flow.occurredOn.slice(8, 10)) - 1
    perDay[index] = sumCents([perDay[index] ?? 0, flow.cents])
  }
  let running = 0
  return perDay.map((value) => (running = sumCents([running, value])))
}

/**
 * Pontos da linha de ritmo do mês. `history` são os meses anteriores que
 * entram na média (só os que têm algum lançamento fazem sentido). Num mês
 * mais curto que o atual, o acumulado do último dia vale para os dias que
 * faltam.
 */
export function spendingPace({
  month,
  flows,
  history,
  today,
  open = [],
}: {
  month: YearMonth
  flows: readonly Flow[]
  history: readonly MonthFlows[]
  today: LocalDate
  /** As contas em aberto do mês (MonthCommitments). */
  open?: readonly { on: LocalDate; cents: Cents }[]
}): PacePoint[] {
  const current = cumulativeByDay(month, flows)
  const past = history.map((h) => cumulativeByDay(h.month, h.flows))
  const rhythm = history.map((h) => cumulativeByDay(h.month, h.rhythm ?? h.flows))
  const todayMonth = monthOf(today)
  const lastVisibleDay =
    month < todayMonth ? current.length : month > todayMonth ? 0 : Number(today.slice(8, 10))

  return current.map((cents, index) => {
    const day = index + 1
    const averageOf = (months: readonly Cents[][]) =>
      months.length === 0
        ? null
        : averageCents(months.map((days) => days[Math.min(index, days.length - 1)] ?? 0))
    return {
      day,
      currentCents: day <= lastVisibleDay ? cents : null,
      knownCents: cents,
      averageCents: averageOf(past),
      rhythmCents: averageOf(rhythm),
      openCents: sumCents(
        open
          .filter((o) => monthOf(o.on) === month && Number(o.on.slice(8, 10)) <= day)
          .map((o) => o.cents),
      ),
    }
  })
}
