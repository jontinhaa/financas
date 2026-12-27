/**
 * Orçamento flexível (ADR 0008 e 0016): teto por categoria, com aviso em 80%
 * e em 100%.
 *
 * Um teto vale do mês em que foi definido em diante, até a pessoa mudar.
 * Teto zero a partir de um mês = sem teto dali em diante. O gasto de uma
 * subcategoria conta também no teto da categoria de cima.
 */
import type { YearMonth } from '../ledger/month.ts'
import { assertCents, sumCents, type Cents } from '../money.ts'
import { progressPercent } from '../shares.ts'
import type { Flow } from './flows.ts'

export const BUDGET_WARNING_PERCENT = 80

export interface BudgetRow {
  categoryId: string
  /** Mês a partir do qual o teto vale. */
  month: YearMonth
  plannedCents: Cents
}

/** Teto de cada categoria no mês (só as que têm teto maior que zero). */
export function effectiveBudgets(month: YearMonth, rows: readonly BudgetRow[]): Map<string, Cents> {
  const latest = new Map<string, BudgetRow>()
  for (const row of rows) {
    assertCents(row.plannedCents, 'teto')
    if (row.month > month) continue
    const seen = latest.get(row.categoryId)
    if (seen === undefined || row.month > seen.month) latest.set(row.categoryId, row)
  }
  const result = new Map<string, Cents>()
  for (const [categoryId, row] of latest) {
    if (row.plannedCents > 0) result.set(categoryId, row.plannedCents)
  }
  return result
}

/**
 * Gasto de cada categoria no período, com o das subcategorias somado também
 * na categoria de cima. `parents` dá a categoria de cima de cada uma (null =
 * primeiro nível). Gasto sem categoria fica de fora.
 */
export function spendingByCategory(
  flows: readonly Flow[],
  parents: ReadonlyMap<string, string | null>,
): Map<string, Cents> {
  const values = new Map<string, Cents[]>()
  const add = (id: string, cents: Cents) => {
    const list = values.get(id)
    if (list === undefined) values.set(id, [cents])
    else list.push(cents)
  }
  for (const flow of flows) {
    if (flow.kind !== 'expense' || flow.categoryId === null) continue
    add(flow.categoryId, flow.cents)
    const parent = parents.get(flow.categoryId) ?? null
    if (parent !== null) add(parent, flow.cents)
  }
  return new Map([...values].map(([id, list]) => [id, sumCents(list)]))
}

export type BudgetLevel = 'ok' | 'warning' | 'over'

export interface BudgetProgress {
  categoryId: string
  plannedCents: Cents
  spentCents: Cents
  /** Quanto falta até o teto (negativo = passou). */
  leftCents: Cents
  /** Percentual do teto já gasto (progressPercent; pode passar de 100). */
  percent: number
  level: BudgetLevel
}

/** Situação de cada teto, do mais apertado para o mais folgado. */
export function budgetProgress(
  budgets: ReadonlyMap<string, Cents>,
  spent: ReadonlyMap<string, Cents>,
): BudgetProgress[] {
  const items: BudgetProgress[] = []
  for (const [categoryId, plannedCents] of budgets) {
    const raw = spent.get(categoryId) ?? 0
    // Estorno maior que as compras não vira "gasto negativo" na barra.
    const spentCents = Math.max(raw, 0)
    const percent = progressPercent(spentCents, plannedCents)
    const level: BudgetLevel =
      spentCents >= plannedCents
        ? 'over'
        : spentCents * 100 >= plannedCents * BUDGET_WARNING_PERCENT
          ? 'warning'
          : 'ok'
    items.push({
      categoryId,
      plannedCents,
      spentCents,
      leftCents: sumCents([plannedCents, -spentCents]),
      percent,
      level,
    })
  }
  return items.sort(
    (a, b) =>
      b.spentCents / b.plannedCents - a.spentCents / a.plannedCents ||
      a.categoryId.localeCompare(b.categoryId),
  )
}
