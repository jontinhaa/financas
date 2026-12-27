/**
 * Os avisos dos vigias com o que eles citam (lançamentos e, se houver, desejos) e
 * com os lançamentos de agora, para dizer se cada um ainda vale (ADR 0053).
 */
import { alertMonths, monthRange, toLocalDate, type LocalDate } from '@financas/core'

import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import {
  ALERTS_LIMIT,
  payloadsOf,
  referencedTransactionIds,
  type LoadedAlerts,
} from '../domain/alertViews.ts'

export async function loadAlerts(
  gateway: LedgerGateway,
  today: LocalDate = toLocalDate(new Date()),
): Promise<LedgerResult<LoadedAlerts>> {
  const alerts = await gateway.listAlerts(ALERTS_LIMIT)
  if (!alerts.ok) return alerts
  const ids = referencedTransactionIds(alerts.value)
  const transactions = ids.length === 0 ? ok([]) : await gateway.listTransactionsByIds(ids)
  if (!transactions.ok) return transactions
  // O nome do desejo só existe no banco: lê a geladeira só se houver lembrete dela.
  const wishes = alerts.value.some((a) => a.monitorKey === 'wish_check')
    ? await gateway.listWishes()
    : ok([])
  if (!wishes.ok) return wishes
  const base = {
    alerts: alerts.value,
    transactions: transactions.value,
    wishes: wishes.value,
    today,
  }
  const months = alertMonths(payloadsOf(alerts.value))
  const [first, last] = [months[0], months.at(-1)]
  const [monthTransactions, budgets, reimbursements] = await Promise.all([
    first === undefined || last === undefined
      ? ok([])
      : gateway.listTransactionsBetween(monthRange(first).first, monthRange(last).nextFirst),
    gateway.listBudgets(),
    gateway.listReimbursements(),
  ])
  if (!monthTransactions.ok) return monthTransactions
  if (!budgets.ok) return budgets
  if (!reimbursements.ok) return reimbursements
  return ok({
    ...base,
    monthTransactions: monthTransactions.value,
    budgets: budgets.value,
    reimbursements: reimbursements.value,
  })
}
