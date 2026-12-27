/**
 * Funções dos painéis (plano dos painéis, tabela 3.3; ADR 0035). As
 * assinaturas e os tipos de saída são o contrato do PR A0; os corpos são da
 * rodada de dados.
 *
 * Todas são puras e trabalham em centavos inteiros. Percentual vai em décimos
 * inteiros (1000 = 100,0%). Datas são civis, no calendário de Belém.
 * Transferência e pagamento de fatura nunca entram em nenhuma saída daqui:
 * todo gasto e toda receita saem de toFlows (ADR 0016), por context.ts.
 */
import { statementFor } from '../card/statement.ts'
import { statementOf, statementPeriod } from '../card/cycle.ts'
import { categoryComparison, type CategoryComparison } from '../dashboard/comparison.ts'
import { historyMonths } from '../dashboard/history.ts'
import { committedRowIds } from '../dashboard/commitments.ts'
import { monthOutlook, restTotal, type MonthRest } from '../dashboard/outlook.ts'
import { spendingPace } from '../dashboard/pace.ts'
import { balancesByAccount } from '../ledger/transaction.ts'
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { sumCents, type Cents } from '../money.ts'
import { sharesOf } from '../shares.ts'
import type { FeeKind } from '../recurring/fees.ts'
import { detectSeries, SERIES_LOOKBACK_DAYS, type SeriesRow } from '../recurring/series.ts'
import { statusKey } from '../recurring/status.ts'
import { addDays, type LocalDate } from '../time.ts'
import {
  byText,
  closedMonths,
  contextOf,
  daysBetween,
  divideCents,
  inMonth,
  monthPeriod,
  monthsIn,
  sumByKey,
  total,
  weekdayOfDate,
  within,
} from './context.ts'
import {
  achievementDates,
  averageOf,
  bankAccounts,
  bestStreak,
  biggestOf,
  biggestPurchaseOf,
  cardsOf,
  dayPassing,
  feeFlows,
  feeKind,
  feeRefundKind,
  fixedTest,
  habitTest,
  HEAT_QUARTERS,
  isRecent,
  isSmall,
  MAX_SLICES,
  missingInstallments,
  placesOf,
  priceDropOf,
  reachDate,
  salariesOf,
  shareTenths,
  streaksOf,
  TOP_SMALL_PLACES,
  weekdayCounts,
  WEEKDAYS,
} from './derive.ts'
import type { InsightsInput } from './input.ts'
import { previousPeriod, type Period } from './period.ts'

/** 0 = domingo, 1 = segunda … 6 = sábado. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface MonthAmount {
  month: YearMonth
  cents: Cents
}

export interface DayAmount {
  date: LocalDate
  cents: Cents
}

/** Um lançamento que se destaca (maior compra, maior pagamento). */
export interface NotableTransaction {
  transactionId: string
  accountId: string
  categoryId: string | null
  occurredOn: LocalDate
  /** Positivo: quanto saiu. */
  cents: Cents
  description: string
}

/** Um lugar, agrupado pela chave de regra da descrição (ruleKeyOf). */
export interface PlaceStat {
  key: string
  /** A descrição mais recente do lugar, para mostrar. */
  label: string
  count: number
  totalCents: Cents
  firstOn: LocalDate
  lastOn: LocalDate
}

// ---------------------------------------------------------------------------
// Mês
// ---------------------------------------------------------------------------

export interface CategorySlice {
  /** null = sem categoria. */
  categoryId: string | null
  cents: Cents
  /** Décimos de percentual: 1000 = 100,0%. */
  shareTenths: number
  /** O mesmo em inteiros: somam 100, sem arredondar os décimos de novo. */
  sharePercent: number
}

export interface CategoryShare {
  totalCents: Cents
  slices: CategorySlice[]
  /** As categorias pequenas somadas; null quando não sobra nada. */
  other: CategorySlice | null
}

/** pizza-do-mes */
export function categoryShare(input: InsightsInput, period: Period): CategoryShare {
  const { expenses } = contextOf(input)
  const byRoot = sumByKey(within(expenses, period), (f) => f.rootId)
  const totalCents = sumCents([...byRoot.values()])
  const ranked = [...byRoot]
    .map(([categoryId, cents]) => ({ categoryId, cents }))
    .sort((a, b) => b.cents - a.cents || String(a.categoryId).localeCompare(String(b.categoryId)))
  const positive = ranked.filter((r) => r.cents > 0)
  const shown = positive.length <= MAX_SLICES ? positive : positive.slice(0, MAX_SLICES - 1)
  const rest = ranked.filter((r) => !shown.includes(r))
  const restCents = sumCents(rest.map((r) => r.cents))
  const parts = [...shown.map((s) => s.cents), ...(rest.length > 0 ? [restCents] : [])]
  const tenths = shareTenths(parts, totalCents)
  const percents = sharesOf(parts, totalCents)
  const share = (i: number) => ({ shareTenths: tenths[i] ?? 0, sharePercent: percents[i] ?? 0 })
  return {
    totalCents,
    slices: shown.map((s, i) => ({ ...s, ...share(i) })),
    other:
      rest.length === 0 ? null : { categoryId: null, cents: restCents, ...share(shown.length) },
  }
}

export interface CategoryRankItem {
  categoryId: string | null
  cents: Cents
  count: number
  previousCents: Cents
  /** Atual menos o período anterior de mesmo tamanho. */
  diffCents: Cents
}

export interface CategoryRanking {
  totalCents: Cents
  items: CategoryRankItem[]
}

/** ranking-categorias */
export function categoryRanking(input: InsightsInput, period: Period): CategoryRanking {
  const { expenses } = contextOf(input)
  const current = within(expenses, period)
  const now = sumByKey(current, (f) => f.rootId)
  const before = sumByKey(within(expenses, previousPeriod(period)), (f) => f.rootId)
  const counts = new Map<string | null, number>()
  for (const f of current) if (f.cents > 0) counts.set(f.rootId, (counts.get(f.rootId) ?? 0) + 1)
  const keys = new Set<string | null>([...now.keys(), ...before.keys()])
  const items: CategoryRankItem[] = [...keys].map((categoryId) => {
    const cents = now.get(categoryId) ?? 0
    const previousCents = before.get(categoryId) ?? 0
    return {
      categoryId,
      cents,
      count: counts.get(categoryId) ?? 0,
      previousCents,
      diffCents: sumCents([cents, -previousCents]),
    }
  })
  items.sort(
    (a, b) =>
      b.cents - a.cents ||
      b.previousCents - a.previousCents ||
      String(a.categoryId).localeCompare(String(b.categoryId)),
  )
  return { totalCents: total(current), items }
}

export interface MoneyThrough {
  inCents: Cents
  outCents: Cents
  /** Entrou menos saiu. */
  netCents: Cents
}

/** quanto-passou */
export function moneyThrough(input: InsightsInput, period: Period): MoneyThrough {
  const { expenses, incomes } = contextOf(input)
  const inCents = total(within(incomes, period))
  const outCents = total(within(expenses, period))
  return { inCents, outCents, netCents: sumCents([inCents, -outCents]) }
}

export interface MonthProjection {
  month: YearMonth
  spentSoFarCents: Cents
  projectedCents: Cents
  /** As parcelas do que ainda deve sair: somadas ao gasto, dão a previsão. */
  rest: MonthRest
  /** Média dos meses de `averageMonths`. */
  averageCents: Cents
  /** Os meses anteriores que entraram na média; vazio = sem histórico. */
  averageMonths: YearMonth[]
}

/** projecao-do-mes */
export function monthProjection(input: InsightsInput): MonthProjection {
  const { expenses } = contextOf(input)
  const month = monthOf(input.today)
  const flowsOf = (m: YearMonth) => within(expenses, monthPeriod(m))
  const averageMonths = historyMonths(month, input.firstActivity)
  const committed =
    input.commitments === undefined ? null : committedRowIds(input.rows, input.commitments)
  const pace = spendingPace({
    month,
    flows: flowsOf(month),
    history: averageMonths.map((m) => {
      const flows = flowsOf(m)
      return {
        month: m,
        flows,
        ...(committed !== null && { rhythm: flows.filter((f) => !committed.has(f.row.id)) }),
      }
    }),
    today: input.today,
    open: input.commitments?.open ?? [],
  })
  const { spentCents, projectedCents, averageCents, rest } = monthOutlook(pace)
  if (projectedCents !== null) {
    return {
      month,
      spentSoFarCents: spentCents,
      projectedCents,
      rest,
      averageCents: averageCents ?? 0,
      averageMonths,
    }
  }
  // Sem histórico, o Início não mostra previsão; aqui vale o ritmo do próprio mês. O que
  // está marcado ou em aberto já faz parte dele, e só passa por cima quando é maior.
  const atThisRate = divideCents(spentCents * pace.length, Number(input.today.slice(8, 10)))
  const sure = sumCents([rest.scheduledCents, rest.openCents])
  const ownRest = { ...rest, rhythmCents: Math.max(sumCents([atThisRate, -spentCents, -sure]), 0) }
  return {
    month,
    spentSoFarCents: spentCents,
    projectedCents: sumCents([spentCents, restTotal(ownRest)]),
    rest: ownRest,
    averageCents: 0,
    averageMonths,
  }
}

export interface FixedItem {
  key: string
  label: string
  cents: Cents
}

export interface FixedVsVariable {
  fixedCents: Cents
  variableCents: Cents
  fixedItems: FixedItem[]
}

/** fixos-x-variaveis: fixos = contas que voltam confirmadas ou cadastradas para pagar + Assinaturas. */
export function fixedVsVariable(input: InsightsInput, period: Period): FixedVsVariable {
  const context = contextOf(input)
  const isFixed = fixedTest(input)
  const fixed = new Map<string, { label: string; cents: Cents[]; lastOn: LocalDate }>()
  const variable: Cents[] = []
  for (const flow of within(context.expenses, period)) {
    const key = isFixed(flow)
    if (key === null) {
      variable.push(flow.cents)
      continue
    }
    const item = fixed.get(key)
    if (item === undefined) {
      fixed.set(key, { label: flow.row.description, cents: [flow.cents], lastOn: flow.occurredOn })
    } else {
      item.cents.push(flow.cents)
      if (flow.occurredOn >= item.lastOn) {
        item.label = flow.row.description
        item.lastOn = flow.occurredOn
      }
    }
  }
  const fixedItems = [...fixed]
    .map(([key, item]) => ({ key, label: item.label, cents: sumCents(item.cents) }))
    .sort((a, b) => b.cents - a.cents || a.key.localeCompare(b.key))
  return {
    fixedCents: sumCents(fixedItems.map((i) => i.cents)),
    variableCents: sumCents(variable),
    fixedItems,
  }
}

export interface SmallExpenses {
  count: number
  totalCents: Cents
  topPlaces: PlaceStat[]
}

/** gastinhos: gasto de até settings.smallExpenseMaxCents. */
export function smallExpenses(input: InsightsInput, period: Period): SmallExpenses {
  const small = within(contextOf(input).expenses, period).filter(isSmall(input))
  return {
    count: small.length,
    totalCents: total(small),
    topPlaces: placesOf(small).slice(0, TOP_SMALL_PLACES),
  }
}

/**
 * O mês corrente só até hoje, e o outro mês até o mesmo dia: comparar metade
 * de um mês com um mês inteiro diria sempre que a pessoa gastou menos.
 */
function sameStretch(input: InsightsInput, month: YearMonth, other: YearMonth) {
  const [now, before] = [monthPeriod(month), monthPeriod(other)]
  if (month !== monthOf(input.today)) return { now, before, untilDay: null }
  const day = input.today.slice(8, 10)
  const until = `${other}-${day}`
  return {
    now: { ...now, to: input.today },
    before: { ...before, to: until < before.to ? until : before.to },
    untilDay: Number(day),
  }
}

export interface MonthVsPrevious {
  month: YearMonth
  previousMonth: YearMonth
  totalCents: Cents
  previousTotalCents: Cents
  /** No mês corrente, os dois vão só até este dia; null = mês inteiro. */
  untilDay: number | null
  /** Reaproveita categoryComparison (ADR 0016). */
  categories: CategoryComparison[]
}

/** comparacao-mes-passado */
export function monthVsPrevious(input: InsightsInput, month: YearMonth): MonthVsPrevious {
  const { expenses, parents } = contextOf(input)
  const previousMonth = shiftMonth(month, -1)
  const { now, before, untilDay } = sameStretch(input, month, previousMonth)
  const flows = within(expenses, now)
  const previous = within(expenses, before)
  return {
    month,
    previousMonth,
    totalCents: total(flows),
    previousTotalCents: total(previous),
    untilDay,
    categories: categoryComparison({
      flows,
      history: [{ month: previousMonth, flows: previous }],
      parents,
    }),
  }
}

export interface SameMonthCategory {
  categoryId: string | null
  cents: Cents
  lastYearCents: Cents
}

export interface SameMonthLastYear {
  month: YearMonth
  lastYearMonth: YearMonth
  totalCents: Cents
  lastYearTotalCents: Cents
  /** No mês corrente, os dois vão só até este dia; null = mês inteiro. */
  untilDay: number | null
  categories: SameMonthCategory[]
}

/** mesmo-mes-ano-passado */
export function sameMonthLastYear(input: InsightsInput, month: YearMonth): SameMonthLastYear {
  const { expenses } = contextOf(input)
  const lastYearMonth = shiftMonth(month, -12)
  const stretch = sameStretch(input, month, lastYearMonth)
  const now = within(expenses, stretch.now)
  const before = within(expenses, stretch.before)
  const nowBy = sumByKey(now, (f) => f.rootId)
  const beforeBy = sumByKey(before, (f) => f.rootId)
  const keys = new Set<string | null>([...nowBy.keys(), ...beforeBy.keys()])
  const categories = [...keys]
    .map((categoryId) => ({
      categoryId,
      cents: nowBy.get(categoryId) ?? 0,
      lastYearCents: beforeBy.get(categoryId) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.cents - a.cents ||
        b.lastYearCents - a.lastYearCents ||
        String(a.categoryId).localeCompare(String(b.categoryId)),
    )
  return {
    month,
    lastYearMonth,
    totalCents: total(now),
    lastYearTotalCents: total(before),
    untilDay: stretch.untilDay,
    categories,
  }
}

// ---------------------------------------------------------------------------
// Saldos
// ---------------------------------------------------------------------------

export interface AccountBalance {
  accountId: string
  balanceCents: Cents
}

export interface BankBalances {
  /** Contas que não são cartão, sem as arquivadas. */
  accounts: AccountBalance[]
  totalCents: Cents
}

/** saldo-bancos */
export function bankBalances(input: InsightsInput): BankBalances {
  const banks = bankAccounts(input)
  // Saldo de hoje: o que está agendado para depois ainda não saiu da conta.
  const balances = balancesByAccount(
    banks,
    input.rows.filter((r) => r.occurredOn <= input.today),
  )
  const accounts = banks.map((a) => ({ accountId: a.id, balanceCents: balances.get(a.id) ?? 0 }))
  return { accounts, totalCents: sumCents(accounts.map((a) => a.balanceCents)) }
}

export interface CardPosition {
  accountId: string
  /** Fatura aberta hoje: compras menos estornos do período que inclui hoje. */
  openStatementCents: Cents
  /**
   * O que prende o limite: a dívida da conta cartão (fatura aberta, fechadas
   * sem pagar e parcelas futuras já gravadas) mais as parcelas que o banco
   * ainda não trouxe (ADR 0035).
   */
  usedLimitCents: Cents
  /** null = limite não informado. */
  limitCents: Cents | null
  closesOn: LocalDate
  dueOn: LocalDate
}

export interface CreditPosition {
  cards: CardPosition[]
  totalOpenCents: Cents
}

/** credito */
export function creditPosition(input: InsightsInput): CreditPosition {
  const cards: CardPosition[] = []
  for (const card of cardsOf(input)) {
    // Só os lançamentos do período da fatura aberta: o total dela não depende
    // dos outros, e calcular todas as faturas do histórico é a parte cara.
    const period = statementPeriod(statementOf(input.today, card.cycle).month, card.cycle)
    const open = statementFor(period.month, {
      ...card.statementInput,
      entries: card.rows.filter(
        (r) => r.occurredOn >= period.opensOn && r.occurredOn <= period.closesOn,
      ),
    })
    const balance = sumCents([
      card.account.openingBalanceCents,
      ...card.rows.map((r) => r.amountCents),
    ])
    const projected = sumCents(
      missingInstallments(card)
        .filter((m) => m.closesOn > input.today)
        .map((m) => m.cents),
    )
    cards.push({
      accountId: card.account.id,
      openStatementCents: open.totalCents,
      usedLimitCents: sumCents([balance < 0 ? -balance : 0, projected]),
      limitCents: card.account.card?.limitCents ?? null,
      closesOn: open.closesOn,
      dueOn: open.dueOn,
    })
  }
  return { cards, totalOpenCents: sumCents(cards.map((c) => c.openStatementCents)) }
}

export interface MonthlyAveragePoint {
  month: YearMonth
  bankEndBalanceCents: Cents
  creditSpendCents: Cents
}

export interface MonthlyAverages {
  /** Quantos meses fechados entraram na média. */
  months: number
  bankEndBalanceAverageCents: Cents
  creditSpendAverageCents: Cents
  series: MonthlyAveragePoint[]
}

/** medias-mensais: os últimos `months` meses fechados. */
export function monthlyAverages(input: InsightsInput, months: number): MonthlyAverages {
  if (!Number.isSafeInteger(months) || months < 1) {
    throw new RangeError(`quantidade de meses inválida: ${String(months)}`)
  }
  const { expensesByMonth } = contextOf(input)
  const closed = closedMonths(input).slice(-months)
  const banks = bankAccounts(input)
  const bankIds = new Set(banks.map((a) => a.id))
  const bankRows = input.rows
    .filter((r) => bankIds.has(r.accountId))
    .sort((a, b) => byText(a.occurredOn, b.occurredOn))
  // Saldo corrido: os lançamentos em ordem de data, somados até o fim de
  // cada mês, sem refazer a soma do histórico para cada mês.
  let running = sumCents(banks.map((a) => a.openingBalanceCents))
  let next = 0
  const series = closed.map((month) => {
    const end = monthPeriod(month).to
    for (let r = bankRows[next]; r !== undefined && r.occurredOn <= end; r = bankRows[++next]) {
      running = sumCents([running, r.amountCents])
    }
    return {
      month,
      bankEndBalanceCents: running,
      creditSpendCents: total(inMonth(expensesByMonth, month).filter((f) => f.onCard)),
    }
  })
  return {
    months: series.length,
    bankEndBalanceAverageCents: averageOf(series.map((p) => p.bankEndBalanceCents)),
    creditSpendAverageCents: averageOf(series.map((p) => p.creditSpendCents)),
    series,
  }
}

export interface StatementCommitment {
  accountId: string
  /** Mês da fatura. */
  month: YearMonth
  cents: Cents
}

export interface InstallmentCommitments {
  byStatement: StatementCommitment[]
  totalCents: Cents
}

/**
 * parcelas-comprometidas: parcelas que ainda vão cair, por fatura. Conta a
 * parcela gravada com data depois de hoje e a projetada (ADR 0035) cuja data
 * esperada é depois de hoje, inclusive na fatura que está aberta.
 */
export function installmentCommitments(input: InsightsInput): InstallmentCommitments {
  const totals = new Map<string, { accountId: string; month: YearMonth; cents: Cents[] }>()
  const add = (accountId: string, month: YearMonth, cents: Cents) => {
    const key = `${accountId}|${month}`
    const item = totals.get(key)
    if (item === undefined) totals.set(key, { accountId, month, cents: [cents] })
    else item.cents.push(cents)
  }
  for (const card of cardsOf(input)) {
    for (const r of card.rows) {
      if (r.installmentGroupId === null || r.transferId !== null) continue
      // Gravada com data depois de hoje: ainda vai cair.
      if (r.occurredOn > input.today) {
        add(card.account.id, statementOf(r.occurredOn, card.cycle).month, -r.amountCents)
      }
    }
    // Projetada (o banco ainda não trouxe) com data depois de hoje, mesmo que
    // caia na fatura aberta. A que já devia ter caído fica de fora: ela é
    // dado faltando, não compromisso (entra no limite usado, ADR 0035).
    for (const m of missingInstallments(card)) {
      if (m.on > input.today) add(card.account.id, m.month, m.cents)
    }
  }
  const byStatement = [...totals.values()]
    .map((t) => ({ accountId: t.accountId, month: t.month, cents: sumCents(t.cents) }))
    .filter((t) => t.cents !== 0)
    .sort((a, b) => a.month.localeCompare(b.month) || a.accountId.localeCompare(b.accountId))
  return { byStatement, totalCents: sumCents(byStatement.map((s) => s.cents)) }
}

export interface SalaryDuration {
  lastSalary: DayAmount | null
  /** Dia em que o gasto desde o salário alcançou o valor; null = ainda não. */
  reachedOn: LocalDate | null
  /** Dias do salário até reachedOn; null = ainda não alcançou. */
  days: number | null
}

/** salario-dura: só as categorias de settings.salaryCategoryIds. */
export function salaryDuration(input: InsightsInput): SalaryDuration {
  const { expenses } = contextOf(input)
  const salaries = salariesOf(input).filter((s) => s.date <= input.today)
  const lastSalary = salaries.at(-1) ?? null
  if (lastSalary === null) return { lastSalary: null, reachedOn: null, days: null }
  const reachedOn = reachDate(expenses, lastSalary, input.today)
  return {
    lastSalary,
    reachedOn,
    days: reachedOn === null ? null : daysBetween(lastSalary.date, reachedOn),
  }
}

export type SavingHabit = { kind: 'category'; categoryId: string } | { kind: 'place'; key: string }

export interface IfSaved {
  spentCents: Cents
  /** O que teria hoje com juros compostos ao dia. */
  wouldHaveCents: Cents
  earnedCents: Cents
  yearlyRateBasisPoints: number
}

/** se-tivesse-guardado: taxa de settings.savingsYearlyRateBasisPoints. */
export function ifSaved(input: InsightsInput, habit: SavingHabit, period: Period): IfSaved {
  const rate = input.settings.savingsYearlyRateBasisPoints
  if (!Number.isSafeInteger(rate) || rate < 0) {
    throw new RangeError(`taxa inválida: ${String(rate)}`)
  }
  const matches = habitTest(input, habit)
  const flows = within(contextOf(input).expenses, period).filter(matches)
  const yearly = 1 + rate / 10_000
  let grown = 0
  for (const flow of flows) {
    const days = Math.max(daysBetween(flow.occurredOn, input.today), 0)
    grown += flow.cents * yearly ** (days / 365)
  }
  const spentCents = total(flows)
  const rounded = Math.round(grown)
  const wouldHaveCents = rounded === 0 ? 0 : rounded
  return {
    spentCents,
    wouldHaveCents,
    earnedCents: sumCents([wouldHaveCents, -spentCents]),
    yearlyRateBasisPoints: rate,
  }
}

// ---------------------------------------------------------------------------
// Padrões
// ---------------------------------------------------------------------------

export interface WeekdayStat {
  weekday: Weekday
  totalCents: Cents
  /** Quantos desses dias da semana cabem no período. */
  dayCount: number
  averageCents: Cents
}

export interface WeekdaySpend {
  days: WeekdayStat[]
  /** O dia de maior média; null sem gasto. */
  top: Weekday | null
}

/** dia-da-semana */
export function weekdaySpend(input: InsightsInput, period: Period): WeekdaySpend {
  const flows = within(contextOf(input).expenses, period)
  const byDay = sumByKey(flows, (f) => weekdayOfDate(f.occurredOn) as Weekday)
  const counts = weekdayCounts(period)
  const days: WeekdayStat[] = WEEKDAYS.map((weekday) => {
    const totalCents = byDay.get(weekday) ?? 0
    const dayCount = counts[weekday] ?? 0
    return { weekday, totalCents, dayCount, averageCents: divideCents(totalCents, dayCount) }
  })
  let top: Weekday | null = null
  let best = 0
  for (const day of days) {
    if (day.averageCents > best) {
      best = day.averageCents
      top = day.weekday
    }
  }
  return { days, top }
}

export interface WeekendVsWeekday {
  weekendDailyAverageCents: Cents
  weekdayDailyAverageCents: Cents
  weekendDays: number
  weekdayDays: number
}

/** fim-de-semana */
export function weekendVsWeekday(input: InsightsInput, period: Period): WeekendVsWeekday {
  const { days } = weekdaySpend(input, period)
  const weekend = days.filter((d) => d.weekday === 0 || d.weekday === 6)
  const weekday = days.filter((d) => d.weekday !== 0 && d.weekday !== 6)
  const sum = (list: WeekdayStat[], pick: (d: WeekdayStat) => number) =>
    list.reduce((acc, d) => acc + pick(d), 0)
  const weekendDays = sum(weekend, (d) => d.dayCount)
  const weekdayDays = sum(weekday, (d) => d.dayCount)
  return {
    weekendDailyAverageCents: divideCents(sumCents(weekend.map((d) => d.totalCents)), weekendDays),
    weekdayDailyAverageCents: divideCents(sumCents(weekday.map((d) => d.totalCents)), weekdayDays),
    weekendDays,
    weekdayDays,
  }
}

/** lugares: por ruleKeyOf da descrição, do mais visitado para o menos. */
export function topPlaces(input: InsightsInput, period: Period): PlaceStat[] {
  return placesOf(within(contextOf(input).expenses, period))
}

export interface FeeItem {
  transactionId: string
  occurredOn: LocalDate
  cents: Cents
  /** Tipo achado pela descrição (recurring/fees.ts); null = só pela categoria. */
  kind: FeeKind | null
}

export interface FeesAndInterest {
  totalCents: Cents
  byMonth: MonthAmount[]
  items: FeeItem[]
}

/** juros-e-tarifas */
export function feesAndInterest(input: InsightsInput, period: Period): FeesAndInterest {
  const fees = within(feeFlows(input), period)
  const items = fees.map((f) => ({
    transactionId: f.row.id,
    occurredOn: f.occurredOn,
    cents: f.cents,
    kind: feeKind(f.row.description) ?? feeRefundKind(f.row.description),
  }))
  const byMonth = [...sumByKey(fees, (f) => monthOf(f.occurredOn))]
    .map(([month, cents]) => ({ month, cents }))
    .sort((a, b) => a.month.localeCompare(b.month))
  return { totalCents: total(fees), byMonth, items }
}

/** 0 = sem gasto, 4 = os dias mais pesados. */
export type HeatLevel = 0 | 1 | 2 | 3 | 4

export interface HeatDay {
  date: LocalDate
  cents: Cents
  level: HeatLevel
}

export interface HeatCalendar {
  days: HeatDay[]
  maxDay: DayAmount | null
  /** Limite inferior de cada faixa de 1 a 4, em centavos. */
  thresholds: Cents[]
}

/** calendario-de-calor */
export function heatCalendar(input: InsightsInput, period: Period): HeatCalendar {
  const byDay = sumByKey(within(contextOf(input).expenses, period), (f) => f.occurredOn)
  const dates: LocalDate[] = []
  for (let d = period.from; d <= period.to; d = addDays(d, 1)) dates.push(d)
  const positive = dates
    .map((d) => byDay.get(d) ?? 0)
    .filter((c) => c > 0)
    .sort((a, b) => a - b)
  const thresholds =
    positive.length === 0
      ? []
      : [1, ...HEAT_QUARTERS.map((q) => positive[Math.floor(q * positive.length)] ?? 1)]
  let maxDay: DayAmount | null = null
  const days = dates.map((date) => {
    const cents = byDay.get(date) ?? 0
    if (cents > 0 && (maxDay === null || cents > maxDay.cents)) maxDay = { date, cents }
    let level = 0
    if (cents > 0) for (const [i, t] of thresholds.entries()) if (cents >= t) level = i + 1
    return { date, cents, level: level as HeatLevel }
  })
  return { days, maxDay, thresholds }
}

export interface SeriesChange {
  key: string
  label: string
  /** null na série nova. */
  fromCents: Cents | null
  toCents: Cents
  on: LocalDate
}

export interface SubscriptionChanges {
  added: SeriesChange[]
  priceUp: SeriesChange[]
  priceDown: SeriesChange[]
}

/** assinaturas-mudaram */
export function subscriptionChanges(input: InsightsInput): SubscriptionChanges {
  const ignored = new Set(
    input.recurring
      .filter((d) => d.status === 'ignored')
      .map((d) => statusKey(d.cadence, d.seriesKey)),
  )
  const context = contextOf(input)
  const byId = new Map(input.rows.map((r) => [r.id, r]))
  // detectSeries só olha gasto sem transferência nem parcela, dentro da
  // janela dele: filtrar antes poupa normalizar o resto do histórico.
  const from = addDays(input.today, -SERIES_LOOKBACK_DAYS)
  const candidates = input.rows.filter(
    (r) =>
      r.amountCents < 0 &&
      r.transferId === null &&
      r.installmentGroupId === null &&
      r.occurredOn >= from &&
      r.occurredOn <= input.today,
  )
  const seriesRows: SeriesRow[] = candidates.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    occurredOn: r.occurredOn,
    amountCents: r.amountCents,
    description: r.description,
    transferId: r.transferId,
    installmentGroupId: r.installmentGroupId,
    onCard: context.cardIds.has(r.accountId),
  }))
  const changes: SubscriptionChanges = { added: [], priceUp: [], priceDown: [] }
  for (const series of detectSeries(seriesRows, input.today)) {
    if (series.cadence !== 'monthly' || ignored.has(statusKey(series.cadence, series.seriesKey))) {
      continue
    }
    const label = byId.get(series.last.id)?.description ?? series.seriesKey
    const base = { key: series.seriesKey, label }
    if (series.isNew) {
      const first = series.charges[0] ?? series.last
      changes.added.push({
        ...base,
        fromCents: null,
        toCents: series.last.amountCents,
        on: first.occurredOn,
      })
      continue
    }
    const up = series.priceChange
    if (up !== null) {
      changes.priceUp.push({
        ...base,
        fromCents: up.from.amountCents,
        toCents: up.to.amountCents,
        on: up.to.occurredOn,
      })
      continue
    }
    const down = priceDropOf(series.charges)
    if (down !== null) changes.priceDown.push({ ...base, ...down })
  }
  return changes
}

export interface NoVariableStreak {
  currentDays: number
  currentSince: LocalDate | null
  bestDays: number
  bestFrom: LocalDate | null
  bestTo: LocalDate | null
}

/** sequencia-sem-gastar: dias seguidos sem gasto variável. */
export function noVariableStreak(input: InsightsInput): NoVariableStreak {
  const streaks = streaksOf(input)
  const current = streaks.at(-1)
  const ongoing = current?.to === input.today ? current : null
  const best = bestStreak(streaks)
  return {
    currentDays: ongoing?.days ?? 0,
    currentSince: ongoing?.from ?? null,
    bestDays: best?.days ?? 0,
    bestFrom: best?.from ?? null,
    bestTo: best?.to ?? null,
  }
}

// ---------------------------------------------------------------------------
// Histórico
// ---------------------------------------------------------------------------

/** compra-mais-cara: o maior gasto em qualquer conta, fora as contas fixas. */
export function biggestPurchase(input: InsightsInput, period: Period): NotableTransaction | null {
  return biggestPurchaseOf(input, within(contextOf(input).expenses, period))
}

/**
 * maior-pagamento: a maior saída única de conta que não é cartão (Pix ou
 * boleto), sem transferência e sem pagamento de fatura.
 */
export function biggestPayment(input: InsightsInput, period: Period): NotableTransaction | null {
  return biggestOf(within(contextOf(input).expenses, period).filter((f) => !f.onCard))
}

/** meses-mais-pesados: do mais pesado para o mais leve. */
export function heaviestMonths(input: InsightsInput, period: Period): MonthAmount[] {
  const { expenses } = contextOf(input)
  const first = input.firstActivity === null ? null : monthOf(input.firstActivity)
  const byMonth = sumByKey(within(expenses, period), (f) => monthOf(f.occurredOn))
  return monthsIn(period)
    .filter((month) => first !== null && month >= first)
    .map((month) => ({ month, cents: byMonth.get(month) ?? 0 }))
    .sort((a, b) => b.cents - a.cents || a.month.localeCompare(b.month))
}

export const RECORD_KINDS = [
  'biggest-day',
  'biggest-purchase',
  'heaviest-month',
  'lightest-month',
  'longest-streak',
] as const
export type RecordKind = (typeof RECORD_KINDS)[number]

export interface RecordEntry<T> {
  value: T
  /** Quando o recorde foi batido (empate: vence o mais antigo). */
  achievedOn: LocalDate
  /** Batido nos últimos 7 dias. */
  isRecent: boolean
}

export interface Records {
  biggestDay: RecordEntry<DayAmount> | null
  biggestPurchase: RecordEntry<NotableTransaction> | null
  heaviestMonth: RecordEntry<MonthAmount> | null
  lightestMonth: RecordEntry<MonthAmount> | null
  longestStreak: RecordEntry<{ days: number; from: LocalDate; to: LocalDate }> | null
}

/** recordes */
const recordsCache = new WeakMap<InsightsInput, Records>()

export function records(input: InsightsInput): Records {
  const cached = recordsCache.get(input)
  if (cached !== undefined) return cached
  const { expenses, expensesByMonth } = contextOf(input)
  const past = expenses.filter((f) => f.occurredOn <= input.today)
  const entry = <T>(value: T, achievedOn: LocalDate): RecordEntry<T> => ({
    value,
    achievedOn,
    isRecent: isRecent(achievedOn, input.today),
  })

  // Dia: a soma do dia; empate fica com o mais antigo (só troca se passar).
  let biggestDay: DayAmount | null = null
  for (const [date, cents] of sumByKey(past, (f) => f.occurredOn)) {
    if (cents > 0 && (biggestDay === null || cents > biggestDay.cents)) biggestDay = { date, cents }
  }
  const purchase = biggestPurchaseOf(input, past)

  // Meses: o mais pesado pode ser o de agora; o mais leve, só um mês fechado.
  const byMonth = sumByKey(past, (f) => monthOf(f.occurredOn))
  const months =
    input.firstActivity === null ? [] : monthsIn({ from: input.firstActivity, to: input.today })
  let heaviest: MonthAmount | null = null
  let heaviestOn: LocalDate | null = null
  let previousMax = 0
  for (const month of months) {
    const cents = byMonth.get(month) ?? 0
    if (cents > previousMax) {
      heaviest = { month, cents }
      heaviestOn = dayPassing(inMonth(expensesByMonth, month), month, previousMax)
      previousMax = cents
    }
  }
  const closed = closedMonths(input).filter((m) => byMonth.has(m))
  let lightest: MonthAmount | null = null
  for (const month of closed) {
    const cents = byMonth.get(month) ?? 0
    if (lightest === null || cents < lightest.cents) lightest = { month, cents }
  }

  const streak = bestStreak(streaksOf(input))
  const result: Records = {
    biggestDay: biggestDay === null ? null : entry(biggestDay, biggestDay.date),
    biggestPurchase: purchase === null ? null : entry(purchase, purchase.occurredOn),
    heaviestMonth: heaviest === null || heaviestOn === null ? null : entry(heaviest, heaviestOn),
    lightestMonth: lightest === null ? null : entry(lightest, monthPeriod(lightest.month).to),
    longestStreak:
      streak === null
        ? null
        : entry({ days: streak.days, from: streak.from, to: streak.to }, streak.achievedOn),
  }
  recordsCache.set(input, result)
  return result
}

export type FirstAndLastSubject =
  { kind: 'place'; key: string } | { kind: 'category'; categoryId: string }

export interface FirstAndLast {
  firstOn: LocalDate
  lastOn: LocalDate
  count: number
  totalCents: Cents
}

/** primeira-e-ultima: null quando nunca aconteceu. */
export function firstAndLast(
  input: InsightsInput,
  subject: FirstAndLastSubject,
): FirstAndLast | null {
  const matches = habitTest(input, subject)
  const flows = contextOf(input).expenses.filter(
    (f) => f.occurredOn <= input.today && f.cents > 0 && matches(f),
  )
  const first = flows[0]
  const last = flows.at(-1)
  if (first === undefined || last === undefined) return null
  return {
    firstOn: first.occurredOn,
    lastOn: last.occurredOn,
    count: flows.length,
    totalCents: total(flows),
  }
}

/** As 8 conquistas. A rodada de dados pode trocar o texto, não os ids. */
export const ACHIEVEMENTS = [
  { id: 'mes-no-azul', title: 'Mês no azul: entrou mais do que saiu' },
  { id: 'abaixo-da-media', title: 'Gastou menos que a média dos 3 meses' },
  { id: 'semana-sem-variavel', title: '7 dias seguidos sem gasto variável' },
  { id: 'mes-sem-juros', title: 'Um mês inteiro sem juros nem tarifa' },
  { id: 'salario-durou', title: 'O salário durou até o próximo' },
  { id: 'menos-gastinhos', title: 'Menos gastinhos que no mês anterior' },
  { id: 'sem-parcela-nova', title: 'Um mês sem parcelamento novo' },
  { id: 'um-ano-de-fin4n', title: 'Um ano de histórico no Fin4n' },
] as const
export type AchievementId = (typeof ACHIEVEMENTS)[number]['id']

export interface Achievement {
  id: AchievementId
  title: string
  /** null = ainda não liberou. */
  unlockedOn: LocalDate | null
  progress: { current: number; target: number }
}

/** conquistas */
export function achievements(input: InsightsInput): Achievement[] {
  const unlocked = achievementDates(input)
  return ACHIEVEMENTS.map(({ id, title }) => {
    const found = unlocked[id]
    return { id, title, unlockedOn: found.on, progress: found.progress }
  })
}
