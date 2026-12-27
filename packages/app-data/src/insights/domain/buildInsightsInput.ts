/**
 * Monta a entrada dos painéis (InsightsInput, plano dos painéis, seção 3.2) a
 * partir do que o app lê do banco. Só traduz formas; quem calcula é o core.
 */
import {
  defaultInsightSettings,
  type InsightAccount,
  type InsightCategory,
  type InsightRow,
  type InsightSettings,
  type InsightsInput,
  type LocalDate,
  type MonthCommitments,
  type RecurringDecision,
  type ReimbursementLink,
  type SeriesRow,
} from '@financas/core'

import type { Account, Category, Reimbursement, Transaction } from '../../ledger/domain/types.ts'

export function toInsightRow(t: Transaction): InsightRow {
  return {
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
  }
}

export function toInsightAccount(a: Account): InsightAccount {
  return {
    id: a.id,
    name: a.name,
    kind: a.kind,
    openingBalanceCents: a.openingBalanceCents,
    archived: a.archivedAt !== null,
    card: a.card === null ? null : { ...a.card },
  }
}

export function toInsightCategory(c: Category): InsightCategory {
  return { id: c.id, name: c.name, kind: c.kind, parentId: c.parentId }
}

export function toReimbursementLink(r: Reimbursement): ReimbursementLink {
  return {
    expenseTransactionId: r.expenseTransactionId,
    amountCents: r.amountCents,
    settledTransactionId: r.settledTransactionId,
  }
}

/** As linhas do detector de contas que voltam (ADR 0027), como em loadRecurring. */
export function toSeriesRows(rows: readonly InsightRow[], cardIds: readonly string[]): SeriesRow[] {
  const cards = new Set(cardIds)
  return rows.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    occurredOn: r.occurredOn,
    amountCents: r.amountCents,
    description: r.description,
    transferId: r.transferId,
    installmentGroupId: r.installmentGroupId,
    onCard: cards.has(r.accountId),
  }))
}

export interface InsightsSource {
  today: LocalDate
  /** O histórico inteiro, já na forma do core (listInsightRows). */
  rows: readonly InsightRow[]
  /** Ativas e arquivadas. */
  accounts: readonly Account[]
  /** Ativas e arquivadas: o histórico usa as duas. */
  categories: readonly Category[]
  reimbursements: readonly Reimbursement[]
  recurring: readonly RecurringDecision[]
  commitments?: MonthCommitments
  /** Os ajustes da pessoa; sem eles, os padrões com as categorias pelo nome. */
  settings?: InsightSettings
}

/** A data do lançamento mais antigo; null = histórico vazio. */
export function firstActivityOf(rows: readonly InsightRow[]): LocalDate | null {
  let first: LocalDate | null = null
  for (const row of rows) if (first === null || row.occurredOn < first) first = row.occurredOn
  return first
}

export function buildInsightsInput(source: InsightsSource): InsightsInput {
  const categories = source.categories.map(toInsightCategory)
  return {
    today: source.today,
    firstActivity: firstActivityOf(source.rows),
    rows: source.rows,
    accounts: source.accounts.map(toInsightAccount),
    categories,
    reimbursements: source.reimbursements.map(toReimbursementLink),
    recurring: [...source.recurring],
    ...(source.commitments !== undefined && { commitments: source.commitments }),
    settings: source.settings ?? defaultInsightSettings(categories),
  }
}
