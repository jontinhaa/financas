/**
 * Comparativo por categoria e receitas por origem (ADR 0016). Os dois agrupam
 * pela categoria de primeiro nível: subcategoria soma na de cima.
 */
import { sumCents, type Cents } from '../money.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import { averageCents, type Flow } from './flows.ts'
import type { MonthFlows } from './pace.ts'

/** Categoria de primeiro nível de cada lançamento; null = sem categoria. */
function topLevel(categoryId: string | null, parents: ReadonlyMap<string, string | null>) {
  if (categoryId === null) return null
  return parents.get(categoryId) ?? categoryId
}

function totalsByTopLevel(
  flows: readonly Flow[],
  kind: TransactionKind,
  parents: ReadonlyMap<string, string | null>,
): Map<string | null, Cents> {
  const values = new Map<string | null, Cents[]>()
  for (const flow of flows) {
    if (flow.kind !== kind) continue
    const key = topLevel(flow.categoryId, parents)
    const list = values.get(key)
    if (list === undefined) values.set(key, [flow.cents])
    else list.push(flow.cents)
  }
  return new Map([...values].map(([key, list]) => [key, sumCents(list)]))
}

export interface CategoryComparison {
  /** null = sem categoria. */
  categoryId: string | null
  currentCents: Cents
  /** Média dos meses anteriores (zero nos meses em que não houve gasto). */
  averageCents: Cents
  /** Atual menos a média: positivo = gastou mais que o normal. */
  diffCents: Cents
}

/**
 * Gasto do mês por categoria ao lado da média dos meses anteriores, do maior
 * gasto atual para o menor. Categoria que só aparece no histórico também
 * entra (gasto atual zero), para mostrar o que deixou de gastar.
 */
export function categoryComparison({
  flows,
  history,
  parents,
}: {
  flows: readonly Flow[]
  history: readonly MonthFlows[]
  parents: ReadonlyMap<string, string | null>
}): CategoryComparison[] {
  const current = totalsByTopLevel(flows, 'expense', parents)
  const past = history.map((h) => totalsByTopLevel(h.flows, 'expense', parents))
  const keys = new Set<string | null>([...current.keys(), ...past.flatMap((m) => [...m.keys()])])
  const items: CategoryComparison[] = []
  for (const categoryId of keys) {
    const currentCents = current.get(categoryId) ?? 0
    const average = averageCents(past.map((m) => m.get(categoryId) ?? 0))
    if (currentCents === 0 && average === 0) continue
    items.push({
      categoryId,
      currentCents,
      averageCents: average,
      diffCents: sumCents([currentCents, -average]),
    })
  }
  return items.sort(
    (a, b) =>
      b.currentCents - a.currentCents ||
      b.averageCents - a.averageCents ||
      String(a.categoryId).localeCompare(String(b.categoryId)),
  )
}

export interface IncomeSource {
  /** null = sem categoria. */
  categoryId: string | null
  cents: Cents
}

/** Receitas do período por origem (categoria de receita), da maior para a menor. */
export function incomeBySource(
  flows: readonly Flow[],
  parents: ReadonlyMap<string, string | null>,
): IncomeSource[] {
  return [...totalsByTopLevel(flows, 'income', parents)]
    .filter(([, cents]) => cents > 0)
    .map(([categoryId, cents]) => ({ categoryId, cents }))
    .sort((a, b) => b.cents - a.cents || String(a.categoryId).localeCompare(String(b.categoryId)))
}
