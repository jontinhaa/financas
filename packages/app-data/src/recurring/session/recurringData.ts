/**
 * Contas que voltam no app (ADR 0027): lê os lançamentos dos últimos 26 meses,
 * o core acha as séries, e as decisões gravadas (em hash) dizem o que já foi
 * conferido. Aqui só se lê, se casa e se traduz.
 */
import {
  addDays,
  detectSeries,
  monthlyReserve,
  nextYearlyDue,
  SERIES_LOOKBACK_DAYS,
  statusKey,
  sumCents,
  yearlyReserve,
  type Cadence,
  type Cents,
  type LocalDate,
  type Series,
  type StoredSeries,
} from '@financas/core'

import { hashToCompare } from '../../bills/session/loadBills.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Transaction } from '../../ledger/domain/types.ts'

/** Meses de histórico para achar o que se repete todo mês. */
export const MIN_MONTHS_FOR_MONTHLY = 3
/** Meses de histórico para achar as contas do ano pelo histórico. */
export const MIN_MONTHS_FOR_YEARLY = 12

export interface SeriesItem {
  series: Series
  /** A descrição da última cobrança, só para mostrar. */
  label: string
  decision: StoredSeries | null
  /** O hash da chave, o mesmo das decisões e das contas a pagar. */
  hash: string
  /** Só anual: quanto guardar por mês até a próxima. */
  reserve: { months: number; monthlyCents: Cents } | null
}

export interface YearlyItem {
  decision: StoredSeries
  label: string
  amountCents: Cents
  anchorOn: LocalDate
  dueOn: LocalDate
  reserve: { months: number; monthlyCents: Cents }
}

export interface RecurringView {
  /** Meses desde o primeiro lançamento (0 = nenhum). */
  historyMonths: number
  /** Achadas e ainda sem decisão. */
  toReview: SeriesItem[]
  /** Mensais marcadas como conta fixa. */
  fixed: SeriesItem[]
  fixedMonthlyCents: Cents
  /** Contas do ano confirmadas, pela âncora. */
  yearly: YearlyItem[]
  yearlyReserveCents: Cents
}

function monthsBetween(first: LocalDate, today: LocalDate): number {
  const [fy = 0, fm = 1] = first.split('-').map(Number)
  const [ty = 0, tm = 1] = today.split('-').map(Number)
  return Math.max(0, (ty - fy) * 12 + (tm - fm))
}

export async function loadRecurring(
  gateway: LedgerGateway,
  input: { accounts: readonly Account[]; today: LocalDate },
): Promise<LedgerResult<RecurringView>> {
  const { today } = input
  const [first, rows, decisions] = await Promise.all([
    gateway.firstTransactionDate(),
    gateway.listTransactionsBetween(addDays(today, -SERIES_LOOKBACK_DAYS), addDays(today, 1)),
    gateway.listSeriesDecisions(),
  ])
  if (!first.ok) return first
  if (!rows.ok) return rows
  if (!decisions.ok) return decisions

  const cards = new Set(input.accounts.filter((a) => a.kind === 'credit_card').map((a) => a.id))
  const byId = new Map(rows.value.map((t) => [t.id, t]))
  const found = detectSeries(
    rows.value.map((t: Transaction) => ({
      id: t.id,
      accountId: t.accountId,
      occurredOn: t.occurredOn,
      amountCents: t.amountCents,
      description: t.description,
      transferId: t.transferId,
      installmentGroupId: t.installment?.groupId ?? null,
      onCard: cards.has(t.accountId),
    })),
    today,
  )

  const stored = new Map(decisions.value.map((d) => [statusKey(d.cadence, d.seriesKey), d]))
  const items: SeriesItem[] = []
  for (const series of found) {
    const hash = await hashToCompare(gateway, series.seriesKey)
    items.push({
      series,
      label: byId.get(series.last.id)?.description ?? series.seriesKey,
      hash,
      decision: stored.get(statusKey(series.cadence, hash)) ?? null,
      reserve: series.cadence === 'yearly' ? yearlyReserve(series, today) : null,
    })
  }

  const fixed = items.filter(
    (i) => i.series.cadence === 'monthly' && i.decision?.status === 'confirmed',
  )
  const yearly = decisions.value.flatMap((decision): YearlyItem[] => {
    const { anchorOn, amountCents } = decision
    if (decision.cadence !== 'yearly' || decision.status !== 'confirmed') return []
    if (anchorOn === null || amountCents === null) return []
    const dueOn = nextYearlyDue(anchorOn, today)
    const anchor = decision.transactionId === null ? undefined : byId.get(decision.transactionId)
    return [
      {
        decision,
        label: anchor?.description ?? 'Conta do ano',
        amountCents,
        anchorOn,
        dueOn,
        reserve: monthlyReserve(amountCents, dueOn, today),
      },
    ]
  })
  yearly.sort(
    (a, b) => a.dueOn.localeCompare(b.dueOn) || a.decision.id.localeCompare(b.decision.id),
  )

  return ok({
    historyMonths: first.value === null ? 0 : monthsBetween(first.value, today),
    toReview: items.filter((i) => i.decision === null),
    fixed,
    fixedMonthlyCents: sumCents(fixed.map((i) => i.series.typicalCents)),
    yearly,
    yearlyReserveCents: sumCents(yearly.map((y) => y.reserve.monthlyCents)),
  })
}

/** "É conta fixa": a anual guarda a âncora (dia, valor e lançamento). */
export function confirmSeries(gateway: LedgerGateway, series: Series) {
  const yearly = series.cadence === 'yearly'
  return gateway.createSeriesDecision({
    seriesKey: series.seriesKey,
    cadence: series.cadence,
    status: 'confirmed',
    anchorOn: yearly ? series.last.occurredOn : null,
    amountCents: yearly ? series.last.amountCents : null,
    transactionId: yearly ? series.last.id : null,
  })
}

export function ignoreSeries(gateway: LedgerGateway, series: Series) {
  return gateway.createSeriesDecision({
    seriesKey: series.seriesKey,
    cadence: series.cadence,
    status: 'ignored',
    anchorOn: null,
    amountCents: null,
    transactionId: null,
  })
}

/** Desfaz a decisão recém-gravada: acha pelo hash e apaga. */
export async function undoSeriesDecision(
  gateway: LedgerGateway,
  seriesKey: string,
  cadence: Cadence,
): Promise<LedgerResult<void>> {
  const [hash, decisions] = await Promise.all([
    gateway.hashSeriesKey(seriesKey),
    gateway.listSeriesDecisions(),
  ])
  if (!hash.ok) return hash
  if (!decisions.ok) return decisions
  const found = decisions.value.find((d) => d.seriesKey === hash.value && d.cadence === cadence)
  return found === undefined ? ok(undefined) : gateway.deleteSeriesDecision(found.id)
}
