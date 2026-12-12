/**
 * Responde a pergunta com os dados da pessoa (ADR 0009 e 0019). Tudo aqui:
 * a IA, quando entra, só traduziu o texto em `Question`. Mesmas contas do
 * painel (ADR 0016): transferência não conta, reembolso sai do gasto,
 * estorno desconta.
 */
import { normalizeText } from '../import/normalize.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import { monthOf, monthRange, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { balancesByAccount } from '../ledger/transaction.ts'
import { sumCents, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'
import {
  budgetProgress,
  effectiveBudgets,
  spendingByCategory,
  type BudgetProgress,
  type BudgetRow,
} from '../dashboard/budget.ts'
import {
  toFlows,
  totalsOf,
  type DashboardRow,
  type Flow,
  type ReimbursementLink,
} from '../dashboard/flows.ts'
import type { Question } from './question.ts'

export interface AnswerCategory {
  id: string
  name: string
  kind: TransactionKind
  parentId: string | null
  archivedAt: string | null
}

export interface AnswerData {
  today: LocalDate
  categories: readonly AnswerCategory[]
  /** Precisa cobrir `questionRange` (pode trazer mais). */
  transactions: readonly DashboardRow[]
  budgets: readonly BudgetRow[]
  reimbursements: readonly ReimbursementLink[]
  /** Só para a pergunta de saldo: contas ativas e todos os lançamentos delas. */
  balances?: {
    accounts: readonly { id: string; openingBalanceCents: Cents }[]
    rows: readonly { accountId: string; amountCents: Cents }[]
  }
}

export type Answer =
  | { kind: 'spent_category'; month: YearMonth; categoryId: string; spentCents: Cents }
  | { kind: 'spent_total'; month: YearMonth; spentCents: Cents }
  | { kind: 'income_total'; month: YearMonth; incomeCents: Cents }
  | { kind: 'balance'; totalCents: Cents; accounts: number }
  | { kind: 'budget_status'; month: YearMonth; items: BudgetProgress[]; categoryId: string | null }
  | {
      kind: 'compare_last_month'
      month: YearMonth
      categoryId: string | null
      currentCents: Cents
      previousCents: Cents
    }
  | {
      kind: 'top_categories'
      month: YearMonth
      /** As categorias de cima, da que mais gastou para a que menos. */
      items: { categoryId: string; spentCents: Cents }[]
      spentCents: Cents
    }
  | { kind: 'category_not_found'; hint: string }
  | { kind: 'category_ambiguous'; hint: string; categoryIds: string[] }
  | { kind: 'future_month'; month: YearMonth }

/** O intervalo de datas que a resposta precisa: o mês e, para comparar, o anterior. */
export function questionRange(question: Question): { first: LocalDate; nextFirst: LocalDate } {
  const start =
    question.intent === 'compare_last_month' ? shiftMonth(question.month, -1) : question.month
  return { first: monthRange(start).first, nextFirst: monthRange(question.month).nextFirst }
}

/** Plural simples: "mercados" acha "Mercado". */
const singular = (word: string) =>
  word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word
const keyOf = (text: string) => normalizeText(text).split(' ').map(singular).join(' ')

type CategoryFind =
  | { ok: true; id: string }
  | { ok: false; answer: Extract<Answer, { kind: 'category_not_found' | 'category_ambiguous' }> }

/**
 * Acha a categoria pelo jeito que a pessoa chamou: nome igual, depois nome que
 * contém a palavra (ou é contido nela). Só categorias de gasto e não arquivadas.
 */
export function findCategory(hint: string, categories: readonly AnswerCategory[]): CategoryFind {
  const usable = categories.filter((c) => c.archivedAt === null && c.kind === 'expense')
  const key = keyOf(hint)
  const exact = usable.filter((c) => keyOf(c.name) === key)
  if (exact.length === 1 && exact[0] !== undefined) return { ok: true, id: exact[0].id }
  const partial =
    exact.length > 1
      ? exact
      : usable.filter((c) => {
          const name = keyOf(c.name)
          return key.length >= 3 && (name.includes(key) || key.includes(name))
        })
  if (partial.length === 1 && partial[0] !== undefined) return { ok: true, id: partial[0].id }
  if (partial.length === 0) return { ok: false, answer: { kind: 'category_not_found', hint } }
  return {
    ok: false,
    answer: { kind: 'category_ambiguous', hint, categoryIds: partial.map((c) => c.id) },
  }
}

function flowsOf(month: YearMonth, data: AnswerData): Flow[] {
  const kinds = new Map(data.categories.map((c) => [c.id, c.kind]))
  const rows = data.transactions.filter((t) => monthOf(t.occurredOn) === month)
  return toFlows(rows, kinds, data.reimbursements)
}

export function answerQuestion(question: Question, data: AnswerData): Answer {
  const { month } = question
  if (month > monthOf(data.today)) return { kind: 'future_month', month }
  const parents = new Map(data.categories.map((c) => [c.id, c.parentId]))

  let categoryId: string | null = null
  if (
    question.categoryHint !== null &&
    question.intent !== 'balance' &&
    question.intent !== 'top_categories'
  ) {
    const found = findCategory(question.categoryHint, data.categories)
    // Categoria que não existe é melhor dita do que ignorada; só os totais
    // gerais seguem sem ela.
    if (found.ok) categoryId = found.id
    else if (question.intent !== 'income_total' && question.intent !== 'spent_total')
      return found.answer
  }

  switch (question.intent) {
    case 'spent_category':
    case 'spent_total': {
      const flows = flowsOf(month, data)
      if (categoryId === null)
        return { kind: 'spent_total', month, spentCents: totalsOf(flows).spentCents }
      return {
        kind: 'spent_category',
        month,
        categoryId,
        spentCents: Math.max(spendingByCategory(flows, parents).get(categoryId) ?? 0, 0),
      }
    }
    case 'income_total':
      return {
        kind: 'income_total',
        month,
        incomeCents: totalsOf(flowsOf(month, data)).incomeCents,
      }
    case 'balance': {
      const accounts = data.balances?.accounts ?? []
      const balances = balancesByAccount(accounts, data.balances?.rows ?? [])
      return {
        kind: 'balance',
        totalCents: sumCents([...balances.values()]),
        accounts: accounts.length,
      }
    }
    case 'budget_status': {
      const spent = spendingByCategory(flowsOf(month, data), parents)
      const items = budgetProgress(effectiveBudgets(month, data.budgets), spent).filter(
        (b) => categoryId === null || b.categoryId === categoryId,
      )
      return { kind: 'budget_status', month, items, categoryId }
    }
    case 'top_categories': {
      // Só as categorias de cima: a subcategoria já soma na mãe
      // (spendingByCategory), e listar as duas contaria duas vezes.
      const flows = flowsOf(month, data)
      const items = [...spendingByCategory(flows, parents)]
        .filter(([id, cents]) => (parents.get(id) ?? null) === null && cents > 0)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([categoryId, spentCents]) => ({ categoryId, spentCents }))
      return { kind: 'top_categories', month, items, spentCents: totalsOf(flows).spentCents }
    }
    case 'compare_last_month': {
      const spentIn = (m: YearMonth) => {
        const flows = flowsOf(m, data)
        if (categoryId === null) return totalsOf(flows).spentCents
        return Math.max(spendingByCategory(flows, parents).get(categoryId) ?? 0, 0)
      }
      return {
        kind: 'compare_last_month',
        month,
        categoryId,
        currentCents: spentIn(month),
        previousCents: spentIn(shiftMonth(month, -1)),
      }
    }
  }
}
