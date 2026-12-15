/**
 * Os meses de histórico da simulação (ADR 0026): os mesmos do painel
 * (historyMonths, ADR 0016), já traduzidos em fluxos de gasto e receita.
 */
import { historyMonths } from '../dashboard/history.ts'
import { toFlows, type DashboardRow, type ReimbursementLink } from '../dashboard/flows.ts'
import type { MonthFlows } from '../dashboard/pace.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import { monthOf } from '../ledger/month.ts'
import type { LocalDate } from '../time.ts'

export function purchaseHistory({
  rows,
  categories,
  reimbursements,
  today,
  firstActivity,
}: {
  /** Lançamentos que cobrem pelo menos os 3 meses antes do mês de hoje. */
  rows: readonly DashboardRow[]
  categories: readonly { id: string; kind: TransactionKind }[]
  reimbursements: readonly ReimbursementLink[]
  today: LocalDate
  /** Data do lançamento mais antigo; null = nenhum. */
  firstActivity: LocalDate | null
}): MonthFlows[] {
  const months = historyMonths(monthOf(today), firstActivity)
  const kinds = new Map(categories.map((c) => [c.id, c.kind]))
  const wanted = new Set(months)
  const flows = toFlows(
    rows.filter((r) => wanted.has(monthOf(r.occurredOn))),
    kinds,
    reimbursements,
  )
  return months.map((month) => ({
    month,
    flows: flows.filter((f) => monthOf(f.occurredOn) === month),
  }))
}
