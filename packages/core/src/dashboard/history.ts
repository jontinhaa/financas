/**
 * Quais meses anteriores entram nas médias do painel (ADR 0016): os 3 meses
 * antes do mês mostrado, sem os que ficaram antes do primeiro lançamento da
 * pessoa. Um mês vazio por não usar o app ainda não é um mês sem gasto.
 */
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import type { LocalDate } from '../time.ts'

export const HISTORY_MONTHS = 3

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
  return months
}
