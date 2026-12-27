/**
 * Categoria provável de um lançamento que está sendo digitado: a que a pessoa
 * usou da última vez no mesmo lugar; sem isso, a regra aprendida; sem ela, o
 * lugar que começa igual ("tacaca" e "Tacacá da Esquina"). Só sugere.
 */
import { ruleKeyOf } from '../import/normalize.ts'
import { suggestCategory, type CategoryRule, type RuleCategory } from '../import/rules.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import type { LocalDate } from '../time.ts'

export interface GuessRow {
  categoryId: string | null
  amountCents: number
  occurredOn: LocalDate
  description: string
  transferId: string | null
}

/**
 * O lugar que a pessoa já conhece: o último lançamento com o mesmo nome; sem ele, o do
 * lugar que começa igual, se for um só. Diz de que conta costuma sair ("tacaca 25" vai
 * para o cartão de sempre) e como o nome está escrito.
 */
export function knownPlace<T extends GuessRow>(
  description: string,
  kind: TransactionKind,
  rows: readonly T[],
): T | null {
  const key = ruleKeyOf(description)
  if (key === null) return null
  let same: T | null = null
  const alike = new Map<string, T>()
  for (const row of rows) {
    if (row.transferId !== null || row.amountCents < 0 !== (kind === 'expense')) continue
    const known = ruleKeyOf(row.description)
    if (known === null) continue
    if (known === key) {
      if (same === null || row.occurredOn > same.occurredOn) same = row
    } else if (known.startsWith(`${key} `)) {
      const old = alike.get(known)
      if (old === undefined || row.occurredOn > old.occurredOn) alike.set(known, row)
    }
  }
  if (same !== null) return same
  const [only] = alike.values()
  return alike.size === 1 ? (only ?? null) : null
}

export function guessCategory(
  description: string,
  kind: TransactionKind,
  {
    rows,
    rules,
    categories,
  }: {
    rows: readonly GuessRow[]
    rules: readonly CategoryRule[]
    categories: readonly RuleCategory[]
  },
): string | null {
  const key = ruleKeyOf(description)
  if (key === null) return null
  const usable = new Set(
    categories.filter((c) => c.archivedAt === null && c.kind === kind).map((c) => c.id),
  )
  let last: GuessRow | null = null
  // Começo de nome que leva a duas categorias não diz qual é: aí não chuta.
  const alike = new Set<string>()
  for (const row of rows) {
    if (row.categoryId === null || row.transferId !== null || !usable.has(row.categoryId)) continue
    const known = ruleKeyOf(row.description)
    if (known === key) {
      if (last === null || row.occurredOn > last.occurredOn) last = row
    } else if (known?.startsWith(`${key} `) === true) {
      alike.add(row.categoryId)
    }
  }
  const [only] = alike
  return (
    last?.categoryId ??
    suggestCategory(description, kind === 'expense' ? -1 : 1, rules, categories) ??
    (alike.size === 1 ? (only ?? null) : null)
  )
}
