/**
 * Monta o painel do mês a partir do que foi carregado. Toda conta é do core
 * (regra 7 do AGENTS.md); aqui só se escolhe o que entra em cada cálculo e se
 * põe o nome das categorias. Regras no ADR 0016.
 */
import {
  budgetProgress,
  cardDueUntilMonthEnd,
  categoryComparison,
  effectiveBudgets,
  historyMonths,
  incomeBySource,
  monthForecast,
  monthOf,
  monthRange,
  openReceivables,
  spendingByCategory,
  spendingPace,
  sumCents,
  toFlows,
  totalsOf,
  type BudgetProgress,
  type BudgetRow,
  type CategoryComparison,
  type Cents,
  type Flow,
  type LocalDate,
  type MonthForecast,
  type PacePoint,
  type ReceivablesSummary,
  type TransactionKind,
  type YearMonth,
} from '@financas/core'

import { isCardAccount, statementInput } from '../../card/session/useCardEntries.ts'
import type { Account, Category, Reimbursement, Transaction } from '../../ledger/domain/types.ts'

/** Nome mostrado para o que não tem categoria. */
export const UNCATEGORIZED = 'Sem categoria'

export interface DashboardInput {
  month: YearMonth
  /** Hoje, em Belém. */
  today: LocalDate
  accounts: readonly Account[]
  categories: readonly Category[]
  /** Lançamentos do mês e dos meses da média (dashboardRange). */
  transactions: readonly Transaction[]
  /** Data do lançamento mais antigo de todos; null = nenhum. */
  firstActivity: LocalDate | null
  budgets: readonly BudgetRow[]
  reimbursements: readonly Reimbursement[]
  /** Saldo de cada conta (core). Só usado na previsão do mês corrente. */
  balances: ReadonlyMap<string, Cents>
  /** Todos os lançamentos dos cartões (faturas). Só usado na previsão. */
  cardTransactions: readonly Transaction[]
}

export interface Named<T> {
  item: T
  name: string
}

export interface Dashboard {
  spentCents: Cents
  incomeCents: Cents
  pace: PacePoint[]
  /** Quantos meses anteriores entraram nas médias. */
  historyMonths: number
  budgets: Named<BudgetProgress>[]
  comparison: Named<CategoryComparison>[]
  incomeSources: { name: string; cents: Cents }[]
  /** Só no mês corrente; mês passado já aconteceu e mês futuro não tem base. */
  forecast: MonthForecast | null
  /** Tudo o que está em aberto, de qualquer mês. */
  receivables: ReceivablesSummary
}

/** Faixa de datas que o painel precisa ler: do 1º mês da média ao fim do mês mostrado. */
export function dashboardRange(month: YearMonth, firstActivity: LocalDate | null) {
  const start = historyMonths(month, firstActivity)[0] ?? month
  return { first: monthRange(start).first, until: monthRange(month).nextFirst }
}

export function buildDashboard(input: DashboardInput): Dashboard {
  const { month, today, categories } = input
  const kinds = new Map<string, TransactionKind>(categories.map((c) => [c.id, c.kind]))
  const parents = new Map<string, string | null>(categories.map((c) => [c.id, c.parentId]))
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const nameOf = (id: string | null) =>
    id === null ? UNCATEGORIZED : (names.get(id) ?? UNCATEGORIZED)

  const flows = toFlows(
    input.transactions.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      categoryId: t.categoryId,
      amountCents: t.amountCents,
      occurredOn: t.occurredOn,
      transferId: t.transferId,
    })),
    kinds,
    input.reimbursements,
  )
  const byMonth = new Map<YearMonth, Flow[]>()
  for (const flow of flows) {
    const key = monthOf(flow.occurredOn)
    const list = byMonth.get(key)
    if (list === undefined) byMonth.set(key, [flow])
    else list.push(flow)
  }
  const current = byMonth.get(month) ?? []
  const history = historyMonths(month, input.firstActivity).map((m) => ({
    month: m,
    flows: byMonth.get(m) ?? [],
  }))

  const totals = totalsOf(current)
  const spent = spendingByCategory(current, parents)

  let forecast: MonthForecast | null = null
  if (month === monthOf(today)) {
    const active = input.accounts.filter((a) => a.archivedAt === null)
    const cards = active.filter(isCardAccount)
    forecast = monthForecast({
      cashBalanceCents: sumCents(
        active.filter((a) => a.kind !== 'credit_card').map((a) => input.balances.get(a.id) ?? 0),
      ),
      cardDueCents: cardDueUntilMonthEnd(
        month,
        cards.map((c) => statementInput(c, input.cardTransactions, today)),
      ),
      flows: current,
      history,
      cardAccountIds: new Set(cards.map((c) => c.id)),
    })
  }

  return {
    spentCents: totals.spentCents,
    incomeCents: totals.incomeCents,
    pace: spendingPace({ month, flows: current, history, today }),
    historyMonths: history.length,
    budgets: budgetProgress(effectiveBudgets(month, input.budgets), spent).map((item) => ({
      item,
      name: nameOf(item.categoryId),
    })),
    comparison: categoryComparison({ flows: current, history, parents }).map((item) => ({
      item,
      name: nameOf(item.categoryId),
    })),
    incomeSources: incomeBySource(current, parents).map((s) => ({
      name: nameOf(s.categoryId),
      cents: s.cents,
    })),
    forecast,
    receivables: openReceivables(input.reimbursements),
  }
}
