/**
 * Quais meses anteriores entram nas médias do painel (ADR 0016): os 3 meses
 * antes do mês mostrado, sem os que ficaram antes do primeiro lançamento da
 * pessoa nem o primeiro, se começou pela metade. Um mês vazio por não usar o
 * app ainda não é um mês sem gasto.
 */
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { monthName } from '../monitors/catalog.ts'
import type { LocalDate } from '../time.ts'

export const HISTORY_MONTHS = 3
/** Começou a usar até este dia: o primeiro mês conta como inteiro (ADR 0042 e 0047). */
export const FULL_MONTH_UNTIL_DAY = 5

/** O mês em que a pessoa começou a usar, já no meio dele. null = começou no início. */
export function partialFirstMonth(firstActivity: LocalDate): YearMonth | null {
  return Number(firstActivity.slice(8, 10)) > FULL_MONTH_UNTIL_DAY ? monthOf(firstActivity) : null
}

/**
 * Tira o primeiro mês pela metade: começar no dia 20 não é um mês barato. Se só
 * existe ele, fica: é pouco, mas é o que há.
 */
export function withoutPartial(
  months: readonly YearMonth[],
  firstActivity: LocalDate,
): YearMonth[] {
  const partial = partialFirstMonth(firstActivity)
  return months.length > 1 ? months.filter((m) => m !== partial) : [...months]
}

/**
 * Os meses da média, do mais antigo para o mais recente. `firstActivity` é a
 * data do lançamento mais antigo (null = nenhum ainda).
 */
export function historyMonths(month: YearMonth, firstActivity: LocalDate | null): YearMonth[] {
  if (firstActivity === null) return []
  const first = monthOf(firstActivity)
  const months: YearMonth[] = []
  for (let back = HISTORY_MONTHS; back >= 1; back--) {
    const candidate = shiftMonth(month, -back)
    if (candidate >= first) months.push(candidate)
  }
  return withoutPartial(months, firstActivity)
}

/**
 * "set. a nov.": os meses de uma média. Duas telas podem usar meses diferentes (o
 * Orçamento olha antes deste mês; o Fechamento, antes do que fechou), então o número
 * sempre vai com o período (ADR 0053).
 */
export function spanText(months: readonly YearMonth[]): string {
  const short = (month: YearMonth) => {
    const name = monthName(month)
    return name.length <= 4 ? name : `${name.slice(0, 3)}.`
  }
  const [first, last] = [months[0], months.at(-1)]
  if (first === undefined || last === undefined) return ''
  return first === last ? monthName(first) : `${short(first)} a ${short(last)}`
}
