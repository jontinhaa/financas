/**
 * Os ajustes dos painéis (InsightSettings) que a pessoa trocou, por cima dos
 * padrões (ADR 0035). O que vem do aparelho é desconfiado: valor estranho ou
 * categoria que não existe mais volta para o padrão, sem quebrar a tela.
 */
import { defaultInsightSettings, type InsightCategory, type InsightSettings } from '@financas/core'

/** Teto da taxa anual: 100% a.a. em pontos-base. Acima disso é engano. */
export const MAX_SAVINGS_RATE_BASIS_POINTS = 10_000
/** Teto do "gastinho": R$ 1.000. */
export const MAX_SMALL_EXPENSE_CENTS = 100_000

/** O que fica guardado: só o que a pessoa trocou, só ids e números. */
export type StoredInsightSettings = Partial<{
  salaryCategoryIds: string[]
  smallExpenseMaxCents: number
  savingsYearlyRateBasisPoints: number
  feeCategoryIds: string[]
}>

/**
 * Lista vazia guardada é escolha da pessoa (nenhuma categoria) e fica. Lista
 * que esvaziou porque as categorias sumiram volta para o padrão.
 */
function idsOf(value: unknown, known: ReadonlySet<string>): string[] | null {
  if (!Array.isArray(value)) return null
  if (value.length === 0) return []
  const ids = [...new Set(value.filter((v): v is string => typeof v === 'string' && known.has(v)))]
  return ids.length > 0 ? ids : null
}

function wholeIn(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : null
}

/** Os padrões com o que veio guardado por cima, campo a campo. */
export function mergeInsightSettings(
  categories: readonly Pick<InsightCategory, 'id' | 'name'>[],
  stored: unknown,
): InsightSettings {
  const defaults = defaultInsightSettings(categories)
  if (typeof stored !== 'object' || stored === null) return defaults
  const raw = stored as Record<string, unknown>
  const known = new Set(categories.map((c) => c.id))
  return {
    salaryCategoryIds: idsOf(raw.salaryCategoryIds, known) ?? defaults.salaryCategoryIds,
    smallExpenseMaxCents:
      wholeIn(raw.smallExpenseMaxCents, MAX_SMALL_EXPENSE_CENTS) ?? defaults.smallExpenseMaxCents,
    savingsYearlyRateBasisPoints:
      wholeIn(raw.savingsYearlyRateBasisPoints, MAX_SAVINGS_RATE_BASIS_POINTS) ??
      defaults.savingsYearlyRateBasisPoints,
    feeCategoryIds: idsOf(raw.feeCategoryIds, known) ?? defaults.feeCategoryIds,
  }
}
