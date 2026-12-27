/** Um mês das contas a pagar: as cadastradas, as que o app achou e as faturas. */
import {
  addDays,
  BILL_LATE_DAYS,
  monthRange,
  openBills,
  sumCents,
  type BillDue,
  type Cents,
  type LocalDate,
  type UpcomingItem,
  type YearMonth,
} from '@financas/core'
import { useCallback } from 'react'

import { loadUpcoming } from '../../dashboard/session/useUpcoming.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account } from '../../ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { useLoad } from '../../lib/useLoad.ts'
import {
  loadRecurring,
  type SeriesItem,
  type YearlyItem,
} from '../../recurring/session/recurringData.ts'
import { billSeriesHashes, isRealHash, loadBills, type BillQuestion } from './loadBills.ts'

export interface BillsMonth {
  month: YearMonth
  available: boolean
  /** Do mês; no mês de agora, também as atrasadas recentes do anterior. */
  dues: BillDue[]
  /** Cobranças de outro nome que podem ser uma conta cadastrada. */
  questions: BillQuestion[]
  /** O que sai no mês e não é conta cadastrada: fatura, marcado e o que se repete. */
  others: UpcomingItem[]
  /** Tudo o que ainda sai no mês. */
  openCents: Cents
  /** O que já saiu das contas cadastradas. */
  paidCents: Cents
  /** Achadas pelo app, sem decisão e sem conta cadastrada. */
  toReview: SeriesItem[]
  /** Ditas fixas antes de existir o cadastro. */
  fixed: SeriesItem[]
  yearly: YearlyItem[]
  yearlyReserveCents: Cents
}

/** Além disto o que se repete é só chute: valem as contas cadastradas. */
const AHEAD_DAYS = 62

export async function loadBillsMonth(
  gateway: LedgerGateway,
  { month, accounts, today }: { month: YearMonth; accounts: readonly Account[]; today: LocalDate },
): Promise<LedgerResult<BillsMonth>> {
  const { first, nextFirst } = monthRange(month)
  const last = addDays(nextFirst, -1)
  const isNow = today >= first && today <= last
  const lateFrom = addDays(today, -BILL_LATE_DAYS)
  const limit = addDays(today, AHEAD_DAYS)
  const [bills, recurring, upcoming] = await Promise.all([
    loadBills(gateway, { today, from: isNow && lateFrom < first ? lateFrom : first, to: last }),
    loadRecurring(gateway, { accounts, today }),
    last < today || first > limit
      ? ok(null)
      : loadUpcoming(gateway, { accounts, today, days: daysUntil(today, last, limit) }),
  ])
  if (!bills.ok) return bills
  if (!recurring.ok) return recurring
  if (!upcoming.ok) return upcoming

  const open = openBills(bills.value.dues, today)
  const dues = bills.value.dues.filter(
    (d) => d.dueOn >= first || (d.state === 'late' && open.includes(d)),
  )
  const others = (upcoming.value?.items ?? []).filter(
    (i) => i.source !== 'bill' && i.amountCents < 0 && i.on >= first && i.on <= last,
  )
  const linked = await billSeriesHashes(gateway, bills.value.bills)
  // Daqui saem as sugestões de conta, que gravam o hash: sem o de verdade, esperam a rede.
  const free = (items: SeriesItem[]) =>
    items.filter((i) => !linked.has(i.hash) && isRealHash(i.hash))
  return ok({
    month,
    available: bills.value.available,
    dues,
    questions: bills.value.questions,
    others,
    openCents: sumCents([
      ...dues.filter((d) => d.state === 'due' || d.state === 'late').map((d) => d.amountCents),
      ...others.map((i) => -i.amountCents),
    ]),
    paidCents: sumCents(dues.filter((d) => d.state === 'paid').map((d) => d.amountCents)),
    toReview: free(recurring.value.toReview),
    fixed: free(recurring.value.fixed),
    yearly: recurring.value.yearly,
    yearlyReserveCents: recurring.value.yearlyReserveCents,
  })
}

function daysUntil(today: LocalDate, last: LocalDate, limit: LocalDate): number {
  const end = last < limit ? last : limit
  return Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000)
}

export function useBillsMonth(
  month: YearMonth,
  today: LocalDate,
): { result: LedgerResult<BillsMonth> | null; reload: () => void } {
  const gateway = useLedgerGateway()
  const { status, accounts } = useLedgerData()
  const load = useCallback(
    () => loadBillsMonth(gateway, { month, accounts, today }),
    [gateway, month, accounts, today],
  )
  const { result, reload } = useLoad(`contas-a-pagar:${status}:${month}:${today}`, load)
  return { result: status === 'loading' ? null : result, reload }
}
