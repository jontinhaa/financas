/**
 * Monta o painel do mês a partir do que foi carregado. Toda conta é do core
 * (regra 7 do AGENTS.md); aqui só se escolhe o que entra em cada cálculo e se
 * põe o nome das categorias. Regras no ADR 0016.
 */
import {
  budgetProgress,
  cardDueUntilMonthEnd,
  categoryComparison,
  committedRowIds,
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
  type MonthCommitments,
  type MonthFlows,
  type MonthForecast,
  type OpenCommitment,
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
  /** Saldo de cada conta até hoje (core). Só usado na previsão do mês corrente. */
  balances: ReadonlyMap<string, Cents>
  /** Todos os lançamentos dos cartões (faturas). Só usado na previsão. */
  cardTransactions: readonly Transaction[]
  /** O que já se sabe que sai no mês (ADR 0055); null = só o ritmo dos outros meses. */
  commitments?: MonthCommitments | null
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
  /** Quais são eles: o número da média vai sempre com o período (ADR 0053). */
  averageMonths: readonly YearMonth[]
  budgets: Named<BudgetProgress>[]
  comparison: Named<CategoryComparison>[]
  /**
   * O mesmo comparativo só até o dia de hoje em cada mês: no dia 5, compara com
   * os dias 1 a 5 dos outros. Do que mais subiu ao que mais caiu. Vazio sem
   * histórico e fora do mês corrente.
   */
  changes: Named<CategoryComparison>[]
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

/** Os fluxos do mês e dos meses da média, com as contas conhecidas já separadas do ritmo. */
export function monthFlowsOf(
  input: Pick<
    DashboardInput,
    'month' | 'categories' | 'transactions' | 'reimbursements' | 'firstActivity' | 'commitments'
  >,
): { current: Flow[]; history: MonthFlows[]; open: readonly OpenCommitment[] } {
  const { month } = input
  const kinds = new Map<string, TransactionKind>(input.categories.map((c) => [c.id, c.kind]))
  const toRows = (list: readonly Transaction[]) =>
    list.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      categoryId: t.categoryId,
      amountCents: t.amountCents,
      occurredOn: t.occurredOn,
      transferId: t.transferId,
    }))
  const flowsByMonth = (list: readonly Transaction[]) => {
    const months = new Map<YearMonth, Flow[]>()
    for (const flow of toFlows(toRows(list), kinds, input.reimbursements)) {
      const key = monthOf(flow.occurredOn)
      const own = months.get(key)
      if (own === undefined) months.set(key, [flow])
      else own.push(flow)
    }
    return months
  }
  const byMonth = flowsByMonth(input.transactions)
  const commitments = input.commitments ?? null
  const committed =
    commitments === null
      ? null
      : committedRowIds(
          input.transactions.map((t) => ({
            ...t,
            installmentGroupId: t.installment?.groupId ?? null,
            installmentNumber: t.installment?.number ?? null,
          })),
          commitments,
        )
  const rhythm =
    committed === null ? null : flowsByMonth(input.transactions.filter((t) => !committed.has(t.id)))
  const current = byMonth.get(month) ?? []
  const history = historyMonths(month, input.firstActivity).map((m) => ({
    month: m,
    flows: byMonth.get(m) ?? [],
    ...(rhythm !== null && { rhythm: rhythm.get(m) ?? [] }),
  }))
  return { current, history, open: commitments?.open ?? [] }
}

export function buildDashboard(input: DashboardInput): Dashboard {
  const { month, today, categories } = input
  const parents = new Map<string, string | null>(categories.map((c) => [c.id, c.parentId]))
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const nameOf = (id: string | null) =>
    id === null ? UNCATEGORIZED : (names.get(id) ?? UNCATEGORIZED)

  const { current, history, open } = monthFlowsOf(input)

  const totals = totalsOf(current)
  const spent = spendingByCategory(current, parents)

  let forecast: MonthForecast | null = null
  if (month === monthOf(today)) {
    const active = input.accounts.filter((a) => a.archivedAt === null)
    const cards = active.filter(isCardAccount)
    const cash = new Set(active.filter((a) => a.kind !== 'credit_card').map((a) => a.id))
    forecast = monthForecast({
      month,
      today,
      open,
      cashBalanceCents: sumCents([...cash].map((id) => input.balances.get(id) ?? 0)),
      scheduledCents: sumCents(
        input.transactions
          .filter(
            (t) => cash.has(t.accountId) && t.occurredOn > today && monthOf(t.occurredOn) === month,
          )
          .map((t) => t.amountCents),
      ),
      cardDueCents: cardDueUntilMonthEnd(
        month,
        cards.map((c) => statementInput(c, input.cardTransactions, today)),
      ),
      flows: current,
      history,
      // O arquivado também: o que ele gastou chegou pela fatura, não pela conta.
      cardAccountIds: new Set(
        input.accounts.filter((a) => a.kind === 'credit_card').map((a) => a.id),
      ),
    })
  }

  const day = today.slice(8, 10)
  const untilToday = (list: readonly Flow[]) => list.filter((f) => f.occurredOn.slice(8, 10) <= day)
  const changes =
    month === monthOf(today) && history.length > 0
      ? categoryComparison({
          flows: untilToday(current),
          history: history.map((h) => ({ month: h.month, flows: untilToday(h.flows) })),
          parents,
        })
          .filter((c) => c.diffCents !== 0)
          .sort((a, b) => b.diffCents - a.diffCents)
      : []

  return {
    spentCents: totals.spentCents,
    incomeCents: totals.incomeCents,
    pace: spendingPace({ month, flows: current, history, today, open }),
    historyMonths: history.length,
    averageMonths: history.map((h) => h.month),
    budgets: budgetProgress(effectiveBudgets(month, input.budgets), spent).map((item) => ({
      item,
      name: nameOf(item.categoryId),
    })),
    comparison: categoryComparison({ flows: current, history, parents }).map((item) => ({
      item,
      name: nameOf(item.categoryId),
    })),
    changes: changes.map((item) => ({ item, name: nameOf(item.categoryId) })),
    incomeSources: incomeBySource(current, parents).map((s) => ({
      name: nameOf(s.categoryId),
      cents: s.cents,
    })),
    forecast,
    receivables: openReceivables(input.reimbursements),
  }
}
