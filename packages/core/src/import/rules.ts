/**
 * Regras de categoria que aprendem com as correções (ADR 0014).
 *
 * Ao confirmar um lançamento importado, o app guarda "padrão → categoria"
 * (ruleKeyOf). Na próxima importação, a regra de padrão mais longo contido na
 * descrição sugere a categoria. A sugestão ainda passa pela revisão.
 */
import type { Cents } from '../money.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import { ruleHaystack } from './normalize.ts'

export interface CategoryRule {
  pattern: string
  categoryId: string
  hits: number
  /** ISO; desempata regras de mesmo tamanho e uso. */
  updatedAt: string
}

export interface RuleCategory {
  id: string
  kind: TransactionKind
  archivedAt: string | null
}

/**
 * Categoria sugerida para a descrição, ou null. Só vale categoria ativa e do
 * mesmo tipo do valor: uma regra de "Mercado" (gasto) não categoriza um
 * estorno do mercado (entrada).
 */
export function suggestCategory(
  description: string,
  amountCents: Cents,
  rules: readonly CategoryRule[],
  categories: readonly RuleCategory[],
): string | null {
  const kind: TransactionKind = amountCents < 0 ? 'expense' : 'income'
  const usable = new Set(
    categories.filter((c) => c.archivedAt === null && c.kind === kind).map((c) => c.id),
  )
  const haystack = ruleHaystack(description)

  let best: CategoryRule | null = null
  for (const rule of rules) {
    if (!usable.has(rule.categoryId)) continue
    if (!haystack.includes(` ${rule.pattern} `)) continue
    if (best === null || isBetter(rule, best)) best = rule
  }
  return best?.categoryId ?? null
}

function isBetter(a: CategoryRule, b: CategoryRule): boolean {
  if (a.pattern.length !== b.pattern.length) return a.pattern.length > b.pattern.length
  if (a.hits !== b.hits) return a.hits > b.hits
  return a.updatedAt > b.updatedAt
}
