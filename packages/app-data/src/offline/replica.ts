/**
 * Leituras calculadas sobre a cópia dos lançamentos que fica no aparelho. Cada
 * uma devolve o mesmo que a consulta do Supabase devolveria, na mesma ordem.
 */
import { monthRange, type InsightRow, type LocalDate, type YearMonth } from '@financas/core'

import type { AmountRow, Transaction } from '../ledger/domain/types.ts'

type Rows = readonly Transaction[]

/** Do mais novo ao mais antigo: dia, hora de criação e id. */
export function newestFirst(rows: Rows): Transaction[] {
  return [...rows].sort(
    (a, b) =>
      compare(b.occurredOn, a.occurredOn) ||
      compare(b.createdAt, a.createdAt) ||
      compare(a.id, b.id),
  )
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** `rows` já vem na ordem de newestFirst; filtrar não muda a ordem. */
export const replica = {
  between: (rows: Rows, first: LocalDate, until: LocalDate) =>
    rows.filter((t) => t.occurredOn >= first && t.occurredOn < until),

  month(rows: Rows, month: YearMonth) {
    const { first, nextFirst } = monthRange(month)
    return replica.between(rows, first, nextFirst)
  },

  recent: (rows: Rows, limit: number, until: LocalDate) =>
    rows.filter((t) => t.occurredOn <= until).slice(0, Math.min(Math.max(1, limit), 50)),

  amounts: (rows: Rows, until: LocalDate): AmountRow[] =>
    rows
      .filter((t) => t.occurredOn <= until)
      .map((t) => ({ accountId: t.accountId, amountCents: t.amountCents })),

  ofAccounts(rows: Rows, accountIds: readonly string[]) {
    const wanted = new Set(accountIds)
    return rows.filter((t) => wanted.has(t.accountId))
  },

  pendingReview: (rows: Rows) => rows.filter((t) => t.status === 'pending_review'),

  manual: (rows: Rows, accountIds: readonly string[], from: LocalDate, to: LocalDate) =>
    replica
      .ofAccounts(rows, accountIds)
      .filter((t) => t.source !== 'import' && t.occurredOn >= from && t.occurredOn <= to),

  byIds(rows: Rows, ids: readonly string[]) {
    const wanted = new Set(ids)
    return rows.filter((t) => wanted.has(t.id))
  },

  firstDate: (rows: Rows): LocalDate | null => rows.at(-1)?.occurredOn ?? null,

  /** Do mais antigo ao mais novo, como nos painéis (ADR 0035). */
  insightRows: (rows: Rows): InsightRow[] =>
    [...rows]
      .sort((a, b) => compare(a.occurredOn, b.occurredOn) || compare(a.id, b.id))
      .map((t) => ({
        id: t.id,
        accountId: t.accountId,
        categoryId: t.categoryId,
        amountCents: t.amountCents,
        occurredOn: t.occurredOn,
        transferId: t.transferId,
        description: t.description,
        bankDescription: t.bankDescription,
        tagIds: t.tagIds,
        status: t.status,
        installmentGroupId: t.installment?.groupId ?? null,
        installmentNumber: t.installment?.number ?? null,
        installmentCount: t.installment?.count ?? null,
      })),
}
