/**
 * Fechamento do mês em 5 minutos (ADR 0028): a leitura do mês que fechou e as
 * sugestões das três decisões. Tudo pelas mesmas funções do painel e do
 * Pirarucu (ADR 0016), para a tela e o aviso nunca discordarem.
 *
 * Sem IA e sem gravar nada: quem grava é a tela, com um toque da pessoa.
 */
import { averageCents, totalsOf, type Flow } from './flows.ts'
import { effectiveBudgets, spendingByCategory, type BudgetRow } from './budget.ts'
import type { MonthFlows } from './pace.ts'
import { shiftMonth, type YearMonth } from '../ledger/month.ts'
import { sumCents, type Cents } from '../money.ts'

/** Quantas categorias cada cartão de leitura mostra. */
export const CLOSING_ITEMS = 3
/** O teto sugerido arredonda para cima nestes centavos (R$ 10). */
export const BUDGET_ROUNDING_CENTS = 1000
/** Só sugere mudar o teto quando a diferença passa dos dois. */
export const BUDGET_CHANGE_MIN_PERCENT = 10
export const BUDGET_CHANGE_MIN_CENTS = 2000
/** "Fugiu do plano" só com diferença que a pessoa sente (R$ 15), como o "O que mudou". */
export const WENT_OFF_MIN_CENTS = 1500
/** O foco sugerido é o número de vezes do mês fechado menos este. */
export const FOCUS_SUGGESTED_CUT = 2

export interface ClosingLine {
  categoryId: string
  spentCents: Cents
  /** O teto, quando há; senão a média dos meses anteriores. */
  referenceCents: Cents
  reference: 'budget' | 'average'
  /** spent − reference: positivo fugiu, negativo deu certo. */
  diffCents: Cents
}

export interface MonthClosing {
  month: YearMonth
  spentCents: Cents
  incomeCents: Cents
  /** Receita − gasto. Negativo: o mês fechou sem sobra. */
  leftoverCents: Cents
  /**
   * Previsto × real. Com teto: a soma dos tetos contra o gasto dessas
   * categorias (a filha com teto dentro da mãe com teto não conta duas vezes).
   * Sem teto: a média dos meses anteriores contra o gasto do mês.
   */
  plannedCents: Cents | null
  planned: 'budget' | 'average' | null
  /** O gasto comparado com o previsto. */
  comparedSpentCents: Cents
  wentWell: ClosingLine[]
  wentOff: ClosingLine[]
}

export interface ClosingInput {
  month: YearMonth
  flows: readonly Flow[]
  /** Meses anteriores das médias (historyMonths), sem o mês que fechou. */
  history: readonly MonthFlows[]
  budgets: readonly BudgetRow[]
  parents: ReadonlyMap<string, string | null>
}

function averageByCategory(
  history: readonly MonthFlows[],
  parents: ReadonlyMap<string, string | null>,
): Map<string, Cents> {
  const perMonth = history.map((h) => spendingByCategory(h.flows, parents))
  const ids = new Set(perMonth.flatMap((m) => [...m.keys()]))
  return new Map(
    [...ids].map((id) => [id, averageCents(perMonth.map((m) => Math.max(0, m.get(id) ?? 0)))]),
  )
}

export function monthClosing(input: ClosingInput): MonthClosing {
  const totals = totalsOf(input.flows)
  const spent = spendingByCategory(input.flows, input.parents)
  const budgets = effectiveBudgets(input.month, input.budgets)
  const averages = averageByCategory(input.history, input.parents)

  // Com teto: a categoria do teto (de qualquer nível). Sem teto: só as de
  // cima, para a filha e a mãe não aparecerem as duas.
  const ids = new Set<string>(budgets.keys())
  for (const id of [...spent.keys(), ...averages.keys()]) {
    if ((input.parents.get(id) ?? null) === null) ids.add(id)
  }

  const lines: ClosingLine[] = []
  for (const categoryId of ids) {
    const spentCents = Math.max(0, spent.get(categoryId) ?? 0)
    const budget = budgets.get(categoryId)
    if (budget === undefined && input.history.length === 0) continue
    const referenceCents = budget ?? averages.get(categoryId) ?? 0
    if (spentCents === 0 && referenceCents === 0) continue
    lines.push({
      categoryId,
      spentCents,
      referenceCents,
      reference: budget === undefined ? 'average' : 'budget',
      diffCents: sumCents([spentCents, -referenceCents]),
    })
  }
  const byId = (a: ClosingLine, b: ClosingLine) => a.categoryId.localeCompare(b.categoryId)
  const wentOff = lines
    .filter((l) => l.diffCents >= WENT_OFF_MIN_CENTS)
    .sort((a, b) => b.diffCents - a.diffCents || byId(a, b))
    .slice(0, CLOSING_ITEMS)
  const wentWell = lines
    .filter((l) => l.diffCents < 0 && l.spentCents > 0)
    .sort((a, b) => a.diffCents - b.diffCents || byId(a, b))
    .slice(0, CLOSING_ITEMS)

  // Só os tetos de cima: a filha com teto dentro da mãe com teto já está na mãe.
  const topBudgets = [...budgets].filter(([id]) => {
    const parent = input.parents.get(id) ?? null
    return parent === null || !budgets.has(parent)
  })
  const budgetTotal = sumCents(topBudgets.map(([, cents]) => cents))
  const budgetedSpent = sumCents(topBudgets.map(([id]) => Math.max(0, spent.get(id) ?? 0)))
  const historyTotal =
    input.history.length === 0
      ? null
      : averageCents(input.history.map((h) => totalsOf(h.flows).spentCents))
  return {
    month: input.month,
    spentCents: totals.spentCents,
    incomeCents: totals.incomeCents,
    leftoverCents: sumCents([totals.incomeCents, -totals.spentCents]),
    plannedCents: budgets.size > 0 ? budgetTotal : historyTotal,
    planned: budgets.size > 0 ? 'budget' : historyTotal === null ? null : 'average',
    comparedSpentCents: budgets.size > 0 ? budgetedSpent : totals.spentCents,
    wentWell,
    wentOff,
  }
}

export interface BudgetSuggestion {
  categoryId: string
  currentCents: Cents
  suggestedCents: Cents
  /** A média de onde saiu, sem o arredondamento. */
  averageCents: Cents
}

/**
 * Tetos ajustados ao gasto real: a média dos meses fechados (o que fechou e
 * os anteriores com atividade), arredondada para cima em R$ 10. Só nas
 * categorias que já têm teto no mês novo, e só quando a diferença passa de
 * 10% e de R$ 20: mexer por R$ 3 é ruído. `spentNow` é o que o mês novo já
 * gastou: teto abaixo disso nasceria estourado, então não é sugerido.
 */
export function suggestBudgets(
  newMonth: YearMonth,
  closedMonths: readonly MonthFlows[],
  budgets: readonly BudgetRow[],
  parents: ReadonlyMap<string, string | null>,
  spentNow: ReadonlyMap<string, Cents> = new Map(),
): BudgetSuggestion[] {
  if (closedMonths.length === 0) return []
  const averages = averageByCategory(closedMonths, parents)
  const suggestions: BudgetSuggestion[] = []
  for (const [categoryId, currentCents] of effectiveBudgets(newMonth, budgets)) {
    const average = averages.get(categoryId) ?? 0
    if (average <= 0) continue
    const suggestedCents = Math.ceil(average / BUDGET_ROUNDING_CENTS) * BUDGET_ROUNDING_CENTS
    if (suggestedCents < (spentNow.get(categoryId) ?? 0)) continue
    const diff = Math.abs(suggestedCents - currentCents)
    if (diff <= BUDGET_CHANGE_MIN_CENTS) continue
    if (diff * 100 <= currentCents * BUDGET_CHANGE_MIN_PERCENT) continue
    suggestions.push({ categoryId, currentCents, suggestedCents, averageCents: average })
  }
  return suggestions.sort((a, b) => a.categoryId.localeCompare(b.categoryId))
}

/** O que basta de um lançamento para contar as vezes do foco. */
export interface CountableExpense {
  amountCents: number
  transferId: string | null
  categoryId: string | null
}

/**
 * Quantas vezes houve gasto em cada categoria (a filha conta na mãe também).
 * Conta vezes, não valor: reembolso não desconta (ADR 0028). É a mesma conta
 * do Pirarucu, para o fechamento e o aviso nunca discordarem.
 */
export function expenseCountByCategory(
  transactions: readonly CountableExpense[],
  parents: ReadonlyMap<string, string | null>,
): Map<string, number> {
  const counts = new Map<string, number>()
  const add = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1)
  for (const t of transactions) {
    if (t.amountCents >= 0 || t.transferId !== null || t.categoryId === null) continue
    add(t.categoryId)
    const parent = parents.get(t.categoryId) ?? null
    if (parent !== null) add(parent)
  }
  return counts
}

export interface FocusSuggestion {
  categoryId: string
  /** Vezes no mês que fechou. */
  lastCount: number
  maxCount: number
}

/**
 * O foco sugerido: a categoria que mais fugiu do plano, com o número de vezes
 * do mês fechado menos 2 (mínimo 1). Sem nada que fugiu, a mais frequente.
 */
export function suggestFocus(
  closing: MonthClosing,
  counts: ReadonlyMap<string, number>,
  parents: ReadonlyMap<string, string | null>,
): FocusSuggestion | null {
  const offender = closing.wentOff.find((l) => (counts.get(l.categoryId) ?? 0) > 0)
  let categoryId = offender?.categoryId
  if (categoryId === undefined) {
    const frequent = [...counts]
      .filter(([id]) => (parents.get(id) ?? null) === null)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
    categoryId = frequent?.[0]
  }
  if (categoryId === undefined) return null
  const lastCount = counts.get(categoryId) ?? 0
  return { categoryId, lastCount, maxCount: Math.max(1, lastCount - FOCUS_SUGGESTED_CUT) }
}

/** O mês que o fechamento de `closed` prepara. */
export function closingTargetMonth(closed: YearMonth): YearMonth {
  return shiftMonth(closed, 1)
}
