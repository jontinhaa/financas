/**
 * Entrada de todos os cálculos dos painéis e da retrospectiva (plano dos
 * painéis, seção 3.2). O app monta isto uma vez com o histórico inteiro, e
 * cada função do core calcula a partir daqui, sem tocar no banco.
 *
 * Regra fixa: todo gasto e toda receita passam por toFlows (ADR 0016).
 * Transferência entre contas e pagamento de fatura nunca contam.
 */
import type { MonthCommitments } from '../dashboard/commitments.ts'
import type { DashboardRow, ReimbursementLink } from '../dashboard/flows.ts'
import { normalizeText } from '../import/normalize.ts'
import type { AccountKind, TransactionKind } from '../ledger/kinds.ts'
import type { Cents } from '../money.ts'
import type { Cadence } from '../recurring/series.ts'
import type { SeriesStatus } from '../recurring/status.ts'
import type { LocalDate } from '../time.ts'

export interface InsightRow extends DashboardRow {
  /** Descrição atual (a que a pessoa vê e edita). */
  description: string
  /** Descrição como veio no extrato; null = não importado. */
  bankDescription: string | null
  status: 'pending_review' | 'confirmed'
  installmentGroupId: string | null
  installmentNumber: number | null
  installmentCount: number | null
}

export interface InsightAccount {
  id: string
  name: string
  kind: AccountKind
  openingBalanceCents: Cents
  archived: boolean
  card: { closingDay: number; dueDay: number; limitCents: Cents | null } | null
}

export interface InsightCategory {
  id: string
  name: string
  kind: TransactionKind
  parentId: string | null
}

/**
 * Uma decisão de "contas que voltam" (ADR 0027), já casada no aparelho com a
 * série achada agora. O banco guarda só o hash; a chave em texto existe só
 * na memória, enquanto a tela está aberta, e nunca é gravada.
 */
export interface RecurringDecision {
  seriesKey: string
  cadence: Cadence
  status: SeriesStatus
}

export interface InsightSettings {
  /** Categorias que contam como salário. Padrão: a categoria "Salário". */
  salaryCategoryIds: readonly string[]
  /** Até quanto um gasto é "gastinho". Padrão: 2000 (R$ 20). */
  smallExpenseMaxCents: Cents
  /** Taxa anual do "se tivesse guardado"; 1450 = 14,50% a.a. */
  savingsYearlyRateBasisPoints: number
  /** Categorias de juros e tarifas. Padrão: "Juros e tarifas do cartão". */
  feeCategoryIds: readonly string[]
}

export interface InsightsInput {
  today: LocalDate
  firstActivity: LocalDate | null
  /** Histórico inteiro. */
  rows: readonly InsightRow[]
  accounts: readonly InsightAccount[]
  categories: readonly InsightCategory[]
  reimbursements: readonly ReimbursementLink[]
  /** Séries confirmadas e ignoradas (ADR 0027). */
  recurring: readonly RecurringDecision[]
  /** O que já se sabe que sai neste mês (ADR 0055); sem isto, a previsão usa só o ritmo. */
  commitments?: MonthCommitments
  settings: InsightSettings
}

/**
 * Padrões decididos pelo Jhonatan em 17/12/2026 (plano, seção 5). As
 * categorias vão pelo nome e viram id na carga: id fixo quebraria em outra
 * conta e no repositório público.
 */
export const INSIGHT_DEFAULTS = {
  salaryCategoryName: 'Salário',
  feeCategoryName: 'Juros e tarifas do cartão',
  /** Fixos = contas que voltam confirmadas + esta categoria. */
  subscriptionsCategoryName: 'Assinaturas',
  smallExpenseMaxCents: 2000,
  /** 14,50% a.a.: só o valor de partida, a pessoa troca nos ajustes. */
  savingsYearlyRateBasisPoints: 1450,
} as const

/** Ids das categorias com este nome, sem diferença de acento ou maiúscula. */
export function categoryIdsByName(
  categories: readonly Pick<InsightCategory, 'id' | 'name'>[],
  name: string,
): string[] {
  const wanted = normalizeText(name)
  return categories.filter((c) => normalizeText(c.name) === wanted).map((c) => c.id)
}

/** Os ajustes padrão, com as categorias achadas pelo nome. */
export function defaultInsightSettings(
  categories: readonly Pick<InsightCategory, 'id' | 'name'>[],
): InsightSettings {
  return {
    salaryCategoryIds: categoryIdsByName(categories, INSIGHT_DEFAULTS.salaryCategoryName),
    smallExpenseMaxCents: INSIGHT_DEFAULTS.smallExpenseMaxCents,
    savingsYearlyRateBasisPoints: INSIGHT_DEFAULTS.savingsYearlyRateBasisPoints,
    feeCategoryIds: categoryIdsByName(categories, INSIGHT_DEFAULTS.feeCategoryName),
  }
}
