/**
 * As contas conhecidas do mês (ADR 0055), para a previsão ser uma só no Início, nos
 * painéis, nos planos e no site: o que está em aberto sai de onde a tela Contas a
 * pagar lê, então os dois números sempre batem.
 */
import {
  addDays,
  BILL_LATE_DAYS,
  missingInstallmentsOf,
  monthOf,
  monthRange,
  openBills,
  seriesKeyOf,
  upcoming,
  type LocalDate,
  type MonthCommitments,
  type OpenCommitment,
} from '@financas/core'

import { billSeriesHashes, loadBills } from '../../bills/session/loadBills.ts'
import { isCardAccount } from '../../card/session/useCardEntries.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account } from '../../ledger/domain/types.ts'
import { ledgerWriteVersion } from '../../ledger/session/ledgerWrites.ts'
import { loadRecurring } from '../../recurring/session/recurringData.ts'

const NO_CARDS: ReadonlySet<string> = new Set()

async function read(
  gateway: LedgerGateway,
  accounts: readonly Account[],
  today: LocalDate,
): Promise<LedgerResult<MonthCommitments>> {
  const month = monthOf(today)
  const { nextFirst } = monthRange(month)
  const last = addDays(nextFirst, -1)
  const cards = accounts.filter((a) => a.archivedAt === null).filter(isCardAccount)
  const [bills, book, recurring, scheduled, cardRows] = await Promise.all([
    loadBills(gateway, { today, from: addDays(today, -BILL_LATE_DAYS), to: last }),
    gateway.getBillBook(),
    loadRecurring(gateway, { accounts, today }),
    gateway.listTransactionsBetween(addDays(today, 1), nextFirst),
    gateway.listAccountTransactions(cards.map((c) => c.id)),
  ])
  if (!bills.ok) return bills
  if (!book.ok) return book
  if (!recurring.ok) return recurring
  if (!scheduled.ok) return scheduled
  if (!cardRows.ok) return cardRows
  const linked = await billSeriesHashes(gateway, bills.value.bills)

  const steady = [...recurring.value.fixed, ...recurring.value.toReview].filter(
    (i) => !i.series.isNew && !i.series.fromKeyword,
  )
  // A mesma lista do "O que vem aí", com o que cai no cartão: aqui é gasto do mês.
  const { items } = upcoming({
    today,
    until: last,
    cardAccountIds: NO_CARDS,
    scheduled: scheduled.value,
    statements: [],
    bills: openBills(bills.value.dues, today),
    // Ligada a uma conta a pagar: quem sabe se falta pagar é a conta.
    series: steady
      .filter((i) => !linked.has(i.hash))
      .map(({ series, label }) => ({ series, label })),
  })
  const open: OpenCommitment[] = items
    .filter((i) => i.source !== 'scheduled')
    .map((i) => ({
      label: i.label,
      on: i.on,
      cents: -i.amountCents,
      accountId: i.accountId ?? null,
    }))
  // A parcela que o banco ainda não trouxe também cai neste mês.
  for (const card of cards) {
    const entries = cardRows.value.filter((t) => t.accountId === card.id)
    const missing = missingInstallmentsOf(
      entries.map((t) => ({
        occurredOn: t.occurredOn,
        amountCents: t.amountCents,
        transferId: t.transferId,
        installmentGroupId: t.installment?.groupId ?? null,
        installmentNumber: t.installment?.number ?? null,
        installmentCount: t.installment?.count ?? null,
        imported: t.bankDescription !== null,
      })),
      card.card,
    )
    for (const { on, cents, groupId } of missing) {
      if (on <= today || on > last) continue
      const label = entries.find((t) => t.installment?.groupId === groupId)?.description
      open.push({ label: label ?? card.name, on, cents, accountId: card.id, installment: true })
    }
  }

  const known = new Map<string, number>()
  const know = (key: string | null, cents: number) => {
    if (key !== null && !known.has(key)) known.set(key, cents)
  }
  for (const { series } of steady) know(series.seriesKey, series.typicalCents)
  for (const bill of bills.value.bills) know(seriesKeyOf(bill.name), bill.amountCents)
  // Marcado para os próximos dias: o mesmo nome no mês passado não conta de novo no ritmo.
  for (const t of scheduled.value) {
    if (t.transferId === null && t.amountCents < 0) know(seriesKeyOf(t.description), -t.amountCents)
  }
  return ok({
    month,
    open: open.sort((a, b) => a.on.localeCompare(b.on) || b.cents - a.cents),
    known: [...known].map(([seriesKey, cents]) => ({ seriesKey, cents })),
    paidIds: new Set(
      [
        ...book.value.payments.map((p) => p.transactionId),
        ...bills.value.dues.map((d) => d.charge?.id ?? null),
      ].filter((id) => id !== null),
    ),
  })
}

const answers = new WeakMap<
  LedgerGateway,
  { key: string; answer: Promise<LedgerResult<MonthCommitments>> }
>()

/** Início, painéis e planos pedem o mesmo: uma leitura por mudança nos dados. */
export function loadCommitments(
  gateway: LedgerGateway,
  { accounts, today }: { accounts: readonly Account[]; today: LocalDate },
): Promise<LedgerResult<MonthCommitments>> {
  const key = [today, ledgerWriteVersion(), accounts.map((a) => a.id).join()].join(':')
  const found = answers.get(gateway)
  if (found?.key === key) return found.answer
  const answer = read(gateway, accounts, today)
  const entry = { key, answer }
  answers.set(gateway, entry)
  const forget = () => {
    if (answers.get(gateway) === entry) answers.delete(gateway)
  }
  answer.then((result) => {
    if (!result.ok) forget()
  }, forget)
  return answer
}
