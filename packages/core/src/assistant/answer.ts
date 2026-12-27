/**
 * Responde a pergunta com os dados da pessoa (ADR 0009, 0019 e 0023). Tudo
 * aqui: a IA, quando entra, só traduziu o texto em `Question`. Mesmas contas
 * do painel (ADR 0016): transferência não conta, reembolso sai do gasto,
 * estorno desconta.
 */
import { lastDayOf } from '../card/cycle.ts'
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
import type { MonthForecast } from '../dashboard/forecast.ts'
import type { UpcomingItem } from '../dashboard/upcoming.ts'
import type { FreeMoney } from '../daily/freeMoney.ts'
import { monthOf, monthRange, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { balancesByAccount } from '../ledger/transaction.ts'
import { sumCents, type Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'
import type { Question, QuestionIntent } from './question.ts'
import {
  categoryPath,
  resolveSubject,
  rowsMatchingText,
  type AnswerCategory,
  type NamedItem,
  type Subject,
} from './subject.ts'

export type { AnswerCategory } from './subject.ts'

export interface AnswerData {
  today: LocalDate
  categories: readonly AnswerCategory[]
  /** Precisa cobrir `questionRange` (pode trazer mais). Com `description`, dá para buscar por texto. */
  transactions: readonly DashboardRow[]
  budgets: readonly BudgetRow[]
  reimbursements: readonly ReimbursementLink[]
  /** Só para a pergunta de saldo: contas ativas e todos os lançamentos delas. */
  balances?: {
    accounts: readonly { id: string; openingBalanceCents: Cents }[]
    rows: readonly { accountId: string; amountCents: Cents }[]
  }
  /** Nomes das tags e das contas, para achar o assunto por eles. */
  tags?: readonly NamedItem[]
  accounts?: readonly NamedItem[]
  /**
   * A previsão do mês atual, já calculada pelo painel (o app manda). Sem ela,
   * previsão e "quanto posso gastar" sem teto respondem `needs_app`.
   */
  forecast?: MonthForecast | null
  /** O dinheiro livre e o que vem aí, já calculados (o app manda); o bot não tem. */
  free?: FreeMoney | null
}

/** Uma opção para a pessoa escolher: o rótulo do botão e a pergunta já resolvida. */
export interface AnswerOption {
  label: string
  question: Question
}

export interface AnswerTransaction {
  id: string
  occurredOn: LocalDate
  description: string
  /** Quanto saiu, positivo. */
  spentCents: Cents
}

/** Quando a resposta não é de um mês inteiro: "Hoje", "Na semana passada". */
interface When {
  when?: string
}

export type Answer =
  | ({
      kind: 'spent_category'
      month: YearMonth
      categoryId: string
      spentCents: Cents
      /** Mês atual: o gasto do mês anterior até o mesmo dia (ADR 0023). Sem histórico, não vem. */
      previousToDateCents?: Cents
    } & When)
  | ({
      kind: 'spent_total'
      month: YearMonth
      spentCents: Cents
      previousToDateCents?: Cents
    } & When)
  | ({
      kind: 'spent_subject'
      month: YearMonth
      /** Como mostrar o assunto: nome da tag, da conta ou o texto buscado. */
      label: string
      spentCents: Cents
      count: number
      /** A categoria onde caiu a maior parte; null = sem categoria. */
      topCategoryId: string | null
    } & When)
  | ({ kind: 'income_total'; month: YearMonth; incomeCents: Cents } & When)
  | { kind: 'balance'; totalCents: Cents; accounts: number }
  | { kind: 'budget_status'; month: YearMonth; items: BudgetProgress[]; categoryId: string | null }
  | {
      kind: 'compare_last_month'
      month: YearMonth
      categoryId: string | null
      /** Assunto que não é categoria (tag, conta, texto); null = categoria ou tudo. */
      label: string | null
      currentCents: Cents
      previousCents: Cents
    }
  | ({
      kind: 'top_categories'
      month: YearMonth
      /** As categorias de cima, da que mais gastou para a que menos. */
      items: { categoryId: string; spentCents: Cents }[]
      spentCents: Cents
    } & When)
  /** Quanto dá por dia até a próxima entrada, a mesma conta do Início. */
  | { kind: 'free_money'; free: FreeMoney }
  /** O que já está marcado para entrar e sair. */
  | { kind: 'upcoming'; items: UpcomingItem[] }
  | { kind: 'forecast'; month: YearMonth; forecast: MonthForecast }
  | {
      kind: 'safe_to_spend'
      month: YearMonth
      /** De hoje ao último dia do mês, hoje incluído. */
      daysLeft: number
      /** O que ainda cabe; negativo = passou. */
      leftCents: Cents
      /** De onde veio a conta: os tetos do mês ou a previsão do saldo. */
      basis: 'budget' | 'forecast'
      categoryId: string | null
    }
  | ({
      kind: 'transactions'
      mode: 'list' | 'biggest'
      month: YearMonth
      /** O assunto como a pessoa vê; null = todos os gastos do mês. */
      label: string | null
      items: AnswerTransaction[]
      count: number
      spentCents: Cents
    } & When)
  /** Mais de um assunto encaixa: a pessoa escolhe. */
  | { kind: 'clarify'; hint: string; options: AnswerOption[] }
  /** Nada encaixa; `suggestions` são as categorias com mais gasto no mês. */
  | { kind: 'category_not_found'; hint: string; suggestions: AnswerOption[] }
  | { kind: 'future_month'; month: YearMonth }
  /** Teto existe só por categoria: tag, conta ou texto não têm. */
  | { kind: 'no_budget_for_subject'; label: string }
  /** Previsão é só do mês que está correndo. */
  | { kind: 'forecast_not_current'; month: YearMonth }
  /** O dado não veio (o bot não calcula a previsão): a resposta está no app. */
  | { kind: 'needs_app' }

/** Quantos lançamentos cada resposta lista. */
export const LIST_LIMIT = 5
export const BIGGEST_LIMIT = 3
/** Até onde vai "o que vem aí", o mesmo do Início. */
const UPCOMING_DAYS = 30
/** Quantas sugestões quando o assunto não existe. */
export const SUGGESTION_LIMIT = 3

/** Intenções que olham também o mês anterior (comparar, ou o "mesmo ponto" do gasto). */
const WITH_PREVIOUS = new Set<QuestionIntent>([
  'compare_last_month',
  'spent_total',
  'spent_category',
])

/** O intervalo de datas que a resposta precisa: o mês e, quando compara, o anterior. */
export function questionRange(question: Question): { first: LocalDate; nextFirst: LocalDate } {
  if (question.span !== undefined) {
    return { first: question.span.from, nextFirst: question.span.until }
  }
  const start = WITH_PREVIOUS.has(question.intent) ? shiftMonth(question.month, -1) : question.month
  return { first: monthRange(start).first, nextFirst: monthRange(question.month).nextFirst }
}

/** Intenções que não olham assunto nenhum. */
const NO_SUBJECT = new Set<QuestionIntent>([
  'income_total',
  'balance',
  'top_categories',
  'forecast',
  'upcoming',
])

/** Intenções em que um assunto que não existe vira "todos" em vez de "não achei". */
const ALL_WHEN_MISSING = new Set<QuestionIntent>(['spent_total'])

type Scope =
  | { kind: 'all' }
  | { kind: 'category'; id: string }
  | { kind: 'rows'; label: string; test: (row: DashboardRow) => boolean }

function labelOf(subject: Subject, hint: string | null, data: AnswerData): string {
  switch (subject.kind) {
    case 'category':
      return categoryPath(subject.id, data.categories)
    case 'tag':
      return data.tags?.find((t) => t.id === subject.id)?.name ?? 'tag apagada'
    case 'account':
      return data.accounts?.find((a) => a.id === subject.id)?.name ?? 'conta apagada'
    case 'text':
      return hint ?? subject.text
  }
}

function scopeOf(subject: Subject, label: string, data: AnswerData): Scope {
  switch (subject.kind) {
    case 'category':
      return { kind: 'category', id: subject.id }
    case 'tag':
      return { kind: 'rows', label, test: (row) => row.tagIds?.includes(subject.id) ?? false }
    case 'account':
      return { kind: 'rows', label, test: (row) => row.accountId === subject.id }
    case 'text': {
      const ids = new Set(rowsMatchingText(data.transactions, subject.text).map((r) => r.id))
      return { kind: 'rows', label, test: (row) => ids.has(row.id) }
    }
  }
}

const rowsOf = (month: YearMonth, data: AnswerData) =>
  data.transactions.filter((t) => monthOf(t.occurredOn) === month)

/** O que já aconteceu: "quanto gastei" não conta o que está marcado para a frente (falha A). */
const happened = (rows: DashboardRow[], data: AnswerData) =>
  rows.filter((t) => t.occurredOn <= data.today)

/** Os lançamentos do período da pergunta: o mês, ou "hoje", "em 2025"… */
const rowsAsked = ({ month, span }: Question, data: AnswerData) =>
  happened(
    span === undefined
      ? rowsOf(month, data)
      : data.transactions.filter((t) => t.occurredOn >= span.from && t.occurredOn < span.until),
    data,
  )

const whenOf = ({ span }: Question): When => (span === undefined ? {} : { when: span.label })

function flowsOf(rows: readonly DashboardRow[], data: AnswerData): Flow[] {
  const kinds = new Map(data.categories.map((c) => [c.id, c.kind]))
  return toFlows(rows, kinds, data.reimbursements)
}

/** Categorias de cima, da que mais gastou para a que menos. */
function topCategories(question: Question, data: AnswerData) {
  const parents = new Map(data.categories.map((c) => [c.id, c.parentId]))
  return [...spendingByCategory(flowsOf(rowsAsked(question, data), data), parents)]
    .filter(([id, cents]) => (parents.get(id) ?? null) === null && cents > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([categoryId, spentCents]) => ({ categoryId, spentCents }))
}

/** O tipo no botão quando não é categoria: "Viagem (tag)" não se confunde com a categoria Viagem. */
const KIND_SUFFIX: Partial<Record<Subject['kind'], string>> = { tag: ' (tag)', account: ' (conta)' }

/** A mesma pergunta, com o assunto já resolvido. */
function optionFor(question: Question, subject: Subject, data: AnswerData): AnswerOption {
  const label = labelOf(subject, question.categoryHint, data)
  return {
    label: `${label}${KIND_SUFFIX[subject.kind] ?? ''}`,
    question: { ...question, categoryHint: label, subject },
  }
}

/** O escopo da pergunta, ou a resposta que pede para a pessoa escolher. */
function resolveScope(question: Question, data: AnswerData): Scope | Answer {
  if (NO_SUBJECT.has(question.intent)) return { kind: 'all' }
  const hint = question.categoryHint
  if (question.subject !== undefined) {
    return scopeOf(question.subject, labelOf(question.subject, hint, data), data)
  }
  if (hint === null) return { kind: 'all' }

  const found = resolveSubject(hint, {
    categories: data.categories,
    tags: data.tags ?? [],
    accounts: data.accounts ?? [],
    transactions: data.transactions,
  })
  if (found.kind === 'match')
    return scopeOf(found.subject, labelOf(found.subject, hint, data), data)
  if (found.kind === 'candidates') {
    return {
      kind: 'clarify',
      hint,
      options: found.subjects.map((s) => optionFor(question, s, data)),
    }
  }
  // Assunto que não existe é melhor dito do que ignorado; só o total geral segue sem ele.
  if (ALL_WHEN_MISSING.has(question.intent)) return { kind: 'all' }
  return {
    kind: 'category_not_found',
    hint,
    suggestions: topCategories(question, data)
      .slice(0, SUGGESTION_LIMIT)
      .map((c) => optionFor(question, { kind: 'category', id: c.categoryId }, data)),
  }
}

const isScope = (value: Scope | Answer): value is Scope =>
  value.kind === 'all' || value.kind === 'category' || value.kind === 'rows'

/** Gasto do mês no escopo, até hoje; com `untilDay`, só até esse dia do mês. */
function spentIn(month: YearMonth, scope: Scope, data: AnswerData, untilDay?: number): Cents {
  return spentOn(
    happened(rowsOf(month, data), data).filter(
      (r) => untilDay === undefined || Number(r.occurredOn.slice(8, 10)) <= untilDay,
    ),
    scope,
    data,
  )
}

function spentOn(rows: readonly DashboardRow[], scope: Scope, data: AnswerData): Cents {
  if (scope.kind === 'rows') return totalsOf(flowsOf(rows.filter(scope.test), data)).spentCents
  const flows = flowsOf(rows, data)
  if (scope.kind === 'all') return totalsOf(flows).spentCents
  const parents = new Map(data.categories.map((c) => [c.id, c.parentId]))
  return Math.max(spendingByCategory(flows, parents).get(scope.id) ?? 0, 0)
}

/** Os gastos do mês no escopo (saídas, sem transferência). */
function expenseRows(
  asked: readonly DashboardRow[],
  scope: Scope,
  data: AnswerData,
): DashboardRow[] {
  const parents = new Map(data.categories.map((c) => [c.id, c.parentId]))
  return asked.filter((row) => {
    if (row.transferId !== null || row.amountCents >= 0) return false
    if (scope.kind === 'all') return true
    if (scope.kind === 'rows') return scope.test(row)
    if (row.categoryId === null) return false
    return row.categoryId === scope.id || parents.get(row.categoryId) === scope.id
  })
}

/**
 * No mês atual, quanto o mês anterior tinha gasto até o mesmo dia: "8% abaixo
 * de novembro no mesmo ponto". Sem nenhum lançamento no mês anterior, não há
 * com o que comparar.
 */
function previousToDate(
  month: YearMonth,
  scope: Scope,
  data: AnswerData,
): { previousToDateCents: Cents } | Record<string, never> {
  if (month !== monthOf(data.today)) return {}
  const previous = shiftMonth(month, -1)
  if (rowsOf(previous, data).length === 0) return {}
  const day = Math.min(Number(data.today.slice(8, 10)), lastDayOf(previous))
  return { previousToDateCents: spentIn(previous, scope, data, day) }
}

/** A categoria que mais levou dinheiro entre os lançamentos. */
function mainCategory(rows: readonly DashboardRow[]): string | null {
  const totals = new Map<string, Cents[]>()
  for (const row of rows) {
    if (row.categoryId === null) continue
    const list = totals.get(row.categoryId)
    if (list === undefined) totals.set(row.categoryId, [-row.amountCents])
    else list.push(-row.amountCents)
  }
  let best: { id: string; cents: Cents } | null = null
  for (const [id, list] of totals) {
    const cents = sumCents(list)
    if (best === null || cents > best.cents || (cents === best.cents && id < best.id))
      best = { id, cents }
  }
  return best?.id ?? null
}

/** Dias de hoje ao fim do mês, hoje incluído. */
function daysLeftIn(month: YearMonth, today: LocalDate): number {
  return lastDayOf(month) - Number(today.slice(8, 10)) + 1
}

function safeToSpend(question: Question, scope: Scope, data: AnswerData): Answer {
  const { month } = question
  if (month !== monthOf(data.today)) return { kind: 'forecast_not_current', month }
  // A mesma conta do "livre por dia" do Início: duas respostas diferentes confundem.
  if (scope.kind === 'all' && data.free !== undefined && data.free !== null) {
    return { kind: 'free_money', free: data.free }
  }
  const daysLeft = daysLeftIn(month, data.today)
  const parents = new Map(data.categories.map((c) => [c.id, c.parentId]))
  const spent = spendingByCategory(flowsOf(rowsOf(month, data), data), parents)
  const budgets = budgetProgress(effectiveBudgets(month, data.budgets), spent)

  if (scope.kind === 'rows') return { kind: 'no_budget_for_subject', label: scope.label }
  if (scope.kind === 'category') {
    const item = budgets.find((b) => b.categoryId === scope.id)
    if (item === undefined) return { kind: 'budget_status', month, items: [], categoryId: scope.id }
    return {
      kind: 'safe_to_spend',
      month,
      daysLeft,
      leftCents: item.leftCents,
      basis: 'budget',
      categoryId: scope.id,
    }
  }
  if (budgets.length > 0) {
    // O teto da subcategoria já está dentro do teto da mãe: somar os dois contaria duas vezes.
    const planned = new Set(budgets.map((b) => b.categoryId))
    const roots = budgets.filter((b) => {
      const parent = parents.get(b.categoryId) ?? null
      return parent === null || !planned.has(parent)
    })
    return {
      kind: 'safe_to_spend',
      month,
      daysLeft,
      leftCents: sumCents(roots.map((b) => Math.max(b.leftCents, 0))),
      basis: 'budget',
      categoryId: null,
    }
  }
  if (data.forecast === undefined || data.forecast === null) return { kind: 'needs_app' }
  return {
    kind: 'safe_to_spend',
    month,
    daysLeft,
    leftCents: data.forecast.forecastCents,
    basis: 'forecast',
    categoryId: null,
  }
}

const scopeLabel = (scope: Scope, data: AnswerData): string | null => {
  if (scope.kind === 'all') return null
  if (scope.kind === 'rows') return scope.label
  return categoryPath(scope.id, data.categories)
}

export function answerQuestion(question: Question, data: AnswerData): Answer {
  const { month } = question
  if (question.span === undefined && month > monthOf(data.today))
    return { kind: 'future_month', month }

  const resolved = resolveScope(question, data)
  if (!isScope(resolved)) return resolved
  const scope = resolved
  const asked = rowsAsked(question, data)
  const when = whenOf(question)
  const toDate = () => (question.span === undefined ? previousToDate(month, scope, data) : {})

  switch (question.intent) {
    case 'spent_category':
    case 'spent_total': {
      const spentCents = spentOn(asked, scope, data)
      if (scope.kind === 'all')
        return { kind: 'spent_total', month, spentCents, ...toDate(), ...when }
      if (scope.kind === 'category') {
        return {
          kind: 'spent_category',
          month,
          categoryId: scope.id,
          spentCents,
          ...toDate(),
          ...when,
        }
      }
      const rows = expenseRows(asked, scope, data)
      return {
        ...when,
        kind: 'spent_subject',
        month,
        label: scope.label,
        spentCents,
        count: rows.length,
        topCategoryId: mainCategory(rows),
      }
    }
    case 'income_total':
      return {
        ...when,
        kind: 'income_total',
        month,
        incomeCents: totalsOf(flowsOf(asked, data)).incomeCents,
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
      const parents = new Map(data.categories.map((c) => [c.id, c.parentId]))
      const spent = spendingByCategory(flowsOf(rowsOf(month, data), data), parents)
      const categoryId = scope.kind === 'category' ? scope.id : null
      const items = budgetProgress(effectiveBudgets(month, data.budgets), spent).filter(
        (b) => categoryId === null || b.categoryId === categoryId,
      )
      return { kind: 'budget_status', month, items, categoryId }
    }
    case 'top_categories': {
      // Só as categorias de cima: a subcategoria já soma na mãe
      // (spendingByCategory), e listar as duas contaria duas vezes.
      return {
        ...when,
        kind: 'top_categories',
        month,
        items: topCategories(question, data),
        spentCents: totalsOf(flowsOf(asked, data)).spentCents,
      }
    }
    case 'compare_last_month':
      return {
        kind: 'compare_last_month',
        month,
        categoryId: scope.kind === 'category' ? scope.id : null,
        label: scope.kind === 'rows' ? scope.label : null,
        currentCents: spentIn(month, scope, data),
        previousCents: spentIn(shiftMonth(month, -1), scope, data),
      }
    case 'forecast':
      if (month !== monthOf(data.today)) return { kind: 'forecast_not_current', month }
      if (data.forecast === undefined || data.forecast === null) return { kind: 'needs_app' }
      return { kind: 'forecast', month, forecast: data.forecast }
    case 'safe_to_spend':
      return safeToSpend(question, scope, data)
    case 'list_transactions':
    case 'biggest_expenses': {
      const biggest = question.intent === 'biggest_expenses'
      const rows = expenseRows(asked, scope, data)
      const sorted = [...rows].sort((a, b) =>
        biggest
          ? a.amountCents - b.amountCents || b.occurredOn.localeCompare(a.occurredOn)
          : b.occurredOn.localeCompare(a.occurredOn) || a.id.localeCompare(b.id),
      )
      return {
        ...when,
        kind: 'transactions',
        mode: biggest ? 'biggest' : 'list',
        month,
        label: scopeLabel(scope, data),
        items: sorted.slice(0, biggest ? BIGGEST_LIMIT : LIST_LIMIT).map((row) => ({
          id: row.id,
          occurredOn: row.occurredOn,
          description: row.description ?? '',
          spentCents: -row.amountCents,
        })),
        count: rows.length,
        spentCents: spentOn(asked, scope, data),
      }
    }
    case 'upcoming': {
      if (data.free === undefined || data.free === null) return { kind: 'needs_app' }
      const last = addDays(data.today, UPCOMING_DAYS)
      return {
        kind: 'upcoming',
        items: data.free.trail.filter((d) => d.on <= last).flatMap((d) => d.items),
      }
    }
  }
}
