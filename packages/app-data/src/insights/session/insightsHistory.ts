/**
 * Lê o histórico inteiro que os painéis e os planos usam (ADR 0035): as linhas
 * enxutas, os reembolsos e as contas que a pessoa já confirmou que voltam. Conta
 * a pagar que se repete (ADR 0048) vale como confirmada: foi ela quem cadastrou.
 */
import {
  detectSeries,
  seriesKeyOf,
  statusKey,
  type InsightRow,
  type LocalDate,
  type MonthCommitments,
  type Bill,
  type BillPayment,
  type RecurringDecision,
} from '@financas/core'

import { billSeriesHashes, hashToCompare } from '../../bills/session/loadBills.ts'
import { loadCommitments } from '../../dashboard/session/loadCommitments.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Reimbursement } from '../../ledger/domain/types.ts'
import { toSeriesRows } from '../domain/buildInsightsInput.ts'

export interface InsightsHistory {
  rows: InsightRow[]
  reimbursements: Reimbursement[]
  recurring: RecurringDecision[]
  commitments: MonthCommitments
}

/** O nome no extrato de cada conta que a pessoa já marcou como paga por um lançamento. */
function paidBillSeries(
  bills: readonly Bill[],
  payments: readonly BillPayment[],
  rows: readonly InsightRow[],
): RecurringDecision[] {
  const descriptions = new Map(rows.map((r) => [r.id, r.description]))
  const found = new Map<string, RecurringDecision>()
  for (const { cadence, id } of bills) {
    if (cadence === 'once') continue
    for (const payment of payments) {
      if (payment.billId !== id || payment.transactionId === null) continue
      const seriesKey = seriesKeyOf(descriptions.get(payment.transactionId) ?? '')
      if (seriesKey === null) continue
      found.set(statusKey(cadence, seriesKey), { seriesKey, cadence, status: 'confirmed' })
    }
  }
  return [...found.values()]
}

/**
 * Casa as séries achadas no histórico com as decisões gravadas (em hash).
 * A chave em texto fica só na memória (ADR 0027).
 */
async function resolveRecurring(
  gateway: LedgerGateway,
  rows: readonly InsightRow[],
  cardIds: readonly string[],
  today: LocalDate,
): Promise<LedgerResult<RecurringDecision[]>> {
  const [stored, book] = await Promise.all([gateway.listSeriesDecisions(), gateway.getBillBook()])
  if (!stored.ok) return stored
  if (!book.ok) return book
  const bills = book.value.bills.filter((b) => b.cadence !== 'once')
  if (stored.value.length === 0 && bills.length === 0) return ok([])
  const byHash = new Map(stored.value.map((d) => [statusKey(d.cadence, d.seriesKey), d]))
  const billHashes = await billSeriesHashes(gateway, bills)
  const decisions: RecurringDecision[] = paidBillSeries(bills, book.value.payments, rows)
  for (const series of detectSeries(toSeriesRows(rows, cardIds), today)) {
    const hash = await hashToCompare(gateway, series.seriesKey)
    const match = byHash.get(statusKey(series.cadence, hash))
    if (match !== undefined) {
      decisions.push({ seriesKey: series.seriesKey, cadence: series.cadence, status: match.status })
    } else if (billHashes.has(hash)) {
      decisions.push({
        seriesKey: series.seriesKey,
        cadence: series.cadence,
        status: 'confirmed',
      })
    }
  }
  return ok(decisions)
}

export async function loadInsightsHistory(
  gateway: LedgerGateway,
  accounts: readonly Account[],
  today: LocalDate,
): Promise<LedgerResult<InsightsHistory>> {
  const [rows, reimbursements, commitments] = await Promise.all([
    gateway.listInsightRows(),
    gateway.listReimbursements(),
    loadCommitments(gateway, { accounts, today }),
  ])
  if (!rows.ok) return rows
  if (!reimbursements.ok) return reimbursements
  if (!commitments.ok) return commitments
  const cardIds = accounts.filter((a) => a.kind === 'credit_card').map((a) => a.id)
  const recurring = await resolveRecurring(gateway, rows.value, cardIds, today)
  if (!recurring.ok) return recurring
  return ok({
    rows: rows.value,
    reimbursements: reimbursements.value,
    recurring: recurring.value,
    commitments: commitments.value,
  })
}
