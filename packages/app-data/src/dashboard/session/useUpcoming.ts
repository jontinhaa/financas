import {
  addDays,
  cardStatements,
  detectIncomeSeries,
  openingDebt,
  SERIES_LOOKBACK_DAYS,
  toLocalDate,
  upcoming,
  type LocalDate,
  type Upcoming,
} from '@financas/core'
import { useCallback } from 'react'

import { billSeriesHashes, loadOpenBills } from '../../bills/session/loadBills.ts'
import { isCardAccount, statementInput } from '../../card/session/useCardEntries.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account } from '../../ledger/domain/types.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { useLoad } from '../../lib/useLoad.ts'
import { loadRecurring } from '../../recurring/session/recurringData.ts'

/** Três semanas: pega o próximo salário, a fatura e as contas da virada do mês. */
export const UPCOMING_DAYS = 21

export async function loadUpcoming(
  gateway: LedgerGateway,
  {
    accounts,
    today,
    days = UPCOMING_DAYS,
    withIncome = false,
  }: {
    accounts: readonly Account[]
    today: LocalDate
    days?: number
    /** Conta também a entrada que volta todo mês (salário) e ainda não está lançada. */
    withIncome?: boolean
  },
): Promise<LedgerResult<Upcoming>> {
  const until = addDays(today, days)
  const active = accounts.filter((a) => a.archivedAt === null)
  const cards = active.filter(isCardAccount)
  const [scheduled, cardRows, recurring, bills, past] = await Promise.all([
    gateway.listTransactionsBetween(addDays(today, 1), addDays(until, 1)),
    gateway.listAccountTransactions(cards.map((c) => c.id)),
    loadRecurring(gateway, { accounts, today }),
    loadOpenBills(gateway, { today, until }),
    withIncome
      ? gateway.listTransactionsBetween(addDays(today, -SERIES_LOOKBACK_DAYS), addDays(today, 1))
      : ok([]),
  ])
  if (!scheduled.ok) return scheduled
  if (!cardRows.ok) return cardRows
  if (!recurring.ok) return recurring
  if (!bills.ok) return bills
  if (!past.ok) return past
  const cardIds = new Set(cards.map((c) => c.id))
  const names = new Map(past.value.map((t) => [t.id, t.description]))
  const incomes = detectIncomeSeries(
    past.value.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      occurredOn: t.occurredOn,
      amountCents: t.amountCents,
      description: t.description,
      transferId: t.transferId,
      installmentGroupId: null,
      onCard: cardIds.has(t.accountId),
    })),
    today,
  )
  const linked = await billSeriesHashes(gateway, bills.value.bills)
  // Só o que já se repetiu de verdade: a "nova" e a achada por palavra são suspeita.
  const steady = [...recurring.value.fixed, ...recurring.value.toReview].filter(
    (item) =>
      !item.series.isNew &&
      !item.series.fromKeyword &&
      // Ligada a uma conta a pagar: quem sabe se falta pagar é a conta.
      !linked.has(item.hash),
  )
  return ok(
    upcoming({
      today,
      until,
      cardAccountIds: cardIds,
      scheduled: scheduled.value,
      statements: cards.flatMap((card) =>
        cardStatements(statementInput(card, cardRows.value, today)).map((statement) => ({
          cardId: card.id,
          name: card.name,
          statement,
        })),
      ),
      debts: cards.map((card) => ({
        cardId: card.id,
        name: card.name,
        debt: openingDebt(statementInput(card, cardRows.value, today)),
      })),
      bills: bills.value.open,
      series: [
        ...steady.map(({ series, label }) => ({ series, label })),
        ...incomes.map((series) => ({
          series,
          label: names.get(series.last.id) ?? series.seriesKey,
          income: true,
        })),
      ],
    }),
  )
}

/** Próximos dias da pessoa; null enquanto carrega. */
export function useUpcoming(): LedgerResult<Upcoming> | null {
  const gateway = useLedgerGateway()
  const { status, accounts } = useLedgerData()
  const today = toLocalDate(new Date())
  const load = useCallback(
    () => loadUpcoming(gateway, { accounts, today }),
    [gateway, accounts, today],
  )
  const { result } = useLoad(`upcoming:${status}:${today}`, load)
  return status === 'loading' ? null : result
}
