/**
 * "Cabe no bolso?" (ADR 0026): encaixa uma compra hipotética nas próximas
 * faturas sem gravar nada e diz se cabe, se aperta ou se não cabe.
 *
 * A folga de um mês é medida, não inventada:
 *
 *   folga = receita média − gasto médio fora do cartão − faturas previstas
 *
 * - As médias são dos meses de histórico do painel (até 3, ADR 0016), sem
 *   transferência (pagamento de fatura) e sem reembolso.
 * - A fatura prevista de um cartão num mês é o maior entre o que ela já tem
 *   e as parcelas já marcadas nela + o gasto médio do cartão sem parcela.
 * - Parcela que o banco ainda não trouxe ("3 de 10" gravada, faltam 7) conta
 *   nas faturas seguintes e no limite, como nos painéis (ADR 0035 e 0042).
 * - Compra à vista neste mês não usa a média: vale a previsão do mês (`current`), a
 *   mesma do Início e dos painéis (ADR 0055).
 * - Sem receita no histórico não dá para falar de folga: o veredito olha só
 *   o limite do cartão.
 *
 * Tudo em centavos inteiros (regra 1). "Pela média" é sempre estimativa: os
 * textos dizem isso.
 */
import { addMonthsClamped, statementOf, type CardCycle } from '../card/cycle.ts'
import { installmentSchedule } from '../card/installments.ts'
import { missingInstallmentsOf, type MissingInstallment } from '../card/missing.ts'
import { cardLimit, statementFor, type CardEntry } from '../card/statement.ts'
import { averageCents, totalsOf } from '../dashboard/flows.ts'
import type { MonthFlows } from '../dashboard/pace.ts'
import { monthOf, type YearMonth } from '../ledger/month.ts'
import { assertCents, sumCents, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'

/** Faixa de parcelas do simulador: 1 = à vista no cartão. */
export const MIN_SIMULATED_INSTALLMENTS = 1
export const MAX_SIMULATED_INSTALLMENTS = 48

/** "Aperta" quando a folga de algum mês fica abaixo disto (% da receita média). */
export const TIGHT_SLACK_PERCENT = 10

/** Quantos meses o "se esperar" testa à frente. */
export const MAX_WAIT_MONTHS = 6

/** Lançamento do cartão com o que a simulação precisa além da fatura. */
export interface SimulationEntry extends CardEntry {
  /** Parcelas da mesma compra têm o mesmo grupo. */
  installmentGroupId: string | null
  /**
   * Qual parcela é e quantas são. Sem os dois, as parcelas que o banco ainda
   * não trouxe não entram na conta: quem monta a entrada deve mandar sempre.
   */
  installmentNumber?: number | null
  installmentCount?: number | null
  /** false = lançada à mão: parcela apagada não volta (missingInstallmentsOf). */
  imported?: boolean
  /** Só nas parcelas: o nome da compra, para a "linha das parcelas". */
  description?: string
}

export interface SimulationCard {
  id: string
  cycle: CardCycle
  openingBalanceCents: Cents
  /** null = limite não informado (a conta do limite é pulada). */
  limitCents: Cents | null
  /** Todos os lançamentos do cartão. */
  entries: readonly SimulationEntry[]
}

export interface PurchasePlan {
  /** Valor total da compra, positivo. */
  totalCents: Cents
  /** 1 = à vista. */
  installments: number
  purchasedOn: LocalDate
}

/** De onde sai o dinheiro: um cartão (pelas faturas) ou uma conta (à vista). */
export type PaymentSource = { kind: 'card'; cardId: string } | { kind: 'cash' }

export interface SimulationInput {
  plan: PurchasePlan
  source: PaymentSource
  /** Todos os cartões ativos da pessoa: as faturas de todos pesam na folga. */
  cards: readonly SimulationCard[]
  /** Meses anteriores que entram na média (historyMonths do painel). */
  history: readonly MonthFlows[]
  /** O mês que está correndo, como o Início o prevê. Sem isto (bot), vale a média. */
  current?: { incomeCents: Cents; projectedCents: Cents }
  today: LocalDate
}

/** De onde vem a folga: entra − sai − faturas − compra. */
export interface SlackParts {
  /** average = média dos meses de `history`; month = a previsão deste mês. */
  basis: 'average' | 'month'
  incomeCents: Cents
  /** Fora do cartão na média; tudo, com o cartão, na previsão do mês. */
  spentCents: Cents
  /** As faturas previstas de todos os cartões; zero na previsão do mês. */
  billsCents: Cents
}

export type Verdict =
  /** Folga de pelo menos 10% da receita média em todos os meses. */
  | 'fits'
  /** Algum mês com folga entre zero e 10% da receita. */
  | 'tight'
  /** Algum mês com folga negativa, ou a compra passa do limite livre. */
  | 'no_fit'
  /** Sem receita no histórico: cabe no limite do cartão, mas a folga não dá para medir. */
  | 'limit_only'
  /** Sem receita e sem limite informado: não dá para dizer. */
  | 'unknown'

export type NoFitReason = 'slack' | 'limit'

export interface SimulatedMonth {
  /** Mês da fatura (o do vencimento) ou, à vista, o mês da compra. */
  month: YearMonth
  /** Fatura prevista do cartão escolhido sem a compra (zero à vista). */
  billCents: Cents
  /** Quanto da compra cai neste mês. */
  purchaseCents: Cents
  /** Folga do mês com a compra; null = sem receita para medir. */
  slackCents: Cents | null
  /** As parcelas da folga; null = sem receita para medir. */
  parts: SlackParts | null
}

export interface InstallmentEnding {
  groupId: string
  cardId: string
  description: string
  /** Valor da última parcela gravada (positivo). */
  monthlyCents: Cents
  /** Fatura da última parcela. */
  lastMonth: YearMonth
}

export interface WaitSuggestion {
  /** Quantos meses esperar. */
  months: number
  /** Primeiro mês com a compra, se esperar. */
  firstMonth: YearMonth
  /** A menor folga dos meses da compra, se esperar. */
  minSlackCents: Cents
}

export interface Simulation {
  verdict: Verdict
  /** Só em 'no_fit'. */
  reason: NoFitReason | null
  /** Valor de cada parcela (a 1ª leva o centavo que sobra). */
  installmentCents: Cents
  months: SimulatedMonth[]
  /** A menor folga entre os meses da compra; null = sem receita. */
  minSlackCents: Cents | null
  /** O mês da menor folga. */
  tightestMonth: YearMonth | null
  /** Receita média do histórico (zero = sem receita). */
  averageIncomeCents: Cents
  historyMonths: number
  /** Os meses da média, do mais antigo ao mais novo. */
  averageMonths: YearMonth[]
  /** Limite livre do cartão escolhido hoje; null = à vista ou sem limite. */
  availableLimitCents: Cents | null
  /** Parcelas em andamento nos cartões, da que acaba primeiro para a última. */
  endings: InstallmentEnding[]
  /** Quando aperta ou não cabe pela folga: o primeiro mês em que caberia. */
  wait: WaitSuggestion | null
}

function assertPlan(plan: PurchasePlan): void {
  assertCents(plan.totalCents, 'valor da compra')
  if (plan.totalCents <= 0) throw new RangeError('o valor da compra precisa ser positivo')
  if (
    !Number.isSafeInteger(plan.installments) ||
    plan.installments < MIN_SIMULATED_INSTALLMENTS ||
    plan.installments > MAX_SIMULATED_INSTALLMENTS
  ) {
    throw new RangeError(`número de parcelas inválido: ${String(plan.installments)}`)
  }
  if (plan.totalCents < plan.installments) {
    throw new RangeError('valor menor que um centavo por parcela')
  }
}

/** Onde cada parte da compra cai: mês e valor (positivo). */
function purchaseSchedule(
  plan: PurchasePlan,
  source: PaymentSource,
  card: SimulationCard | undefined,
): { month: YearMonth; cents: Cents }[] {
  if (source.kind === 'cash' || card === undefined) {
    return [{ month: monthOf(plan.purchasedOn), cents: plan.totalCents }]
  }
  if (plan.installments === 1) {
    return [{ month: statementOf(plan.purchasedOn, card.cycle).month, cents: plan.totalCents }]
  }
  return installmentSchedule({
    purchasedOn: plan.purchasedOn,
    totalCents: -plan.totalCents,
    count: plan.installments,
    cycle: card.cycle,
  }).map((p) => ({ month: p.statementMonth, cents: -p.amountCents }))
}

/** Gasto médio do cartão sem parcela, nos meses do histórico (nunca negativo). */
function cardBaseline(card: SimulationCard, months: readonly YearMonth[]): Cents {
  if (months.length === 0) return 0
  const perMonth = months.map((month) =>
    sumCents(
      card.entries
        .filter(
          (e) =>
            e.transferId === null &&
            e.installmentGroupId === null &&
            monthOf(e.occurredOn) === month,
        )
        .map((e) => -e.amountCents),
    ),
  )
  return Math.max(averageCents(perMonth), 0)
}

interface CardModel {
  card: SimulationCard
  baseline: Cents
  /** Parcelas de cada fatura, as gravadas e as que ainda vão cair (positivo). */
  marked: Map<YearMonth, Cents>
  /** Só as que ainda vão cair (o banco não trouxe), por fatura. */
  missing: Map<YearMonth, Cents>
}

/** As que ainda vão cair em fatura que não fechou (a já fechada é dado faltando). */
function pendingInstallments(card: SimulationCard, today: LocalDate): MissingInstallment[] {
  return missingInstallmentsOf(card.entries, card.cycle).filter((m) => m.closesOn > today)
}

function cardModel(
  card: SimulationCard,
  months: readonly YearMonth[],
  today: LocalDate,
): CardModel {
  const missing = new Map<YearMonth, Cents>()
  const marked = new Map<YearMonth, Cents>()
  for (const entry of card.entries) {
    if (entry.installmentGroupId === null || entry.transferId !== null) continue
    const month = statementOf(entry.occurredOn, card.cycle).month
    marked.set(month, sumCents([marked.get(month) ?? 0, -entry.amountCents]))
  }
  for (const { month, cents } of pendingInstallments(card, today)) {
    marked.set(month, sumCents([marked.get(month) ?? 0, cents]))
    missing.set(month, sumCents([missing.get(month) ?? 0, cents]))
  }
  return { card, baseline: cardBaseline(card, months), marked, missing }
}

/** Fatura prevista de um cartão num mês, sem a compra. */
function projectedBill(model: CardModel, month: YearMonth, today: LocalDate): Cents {
  const { card } = model
  const current = statementFor(month, {
    entries: card.entries,
    cycle: card.cycle,
    openingBalanceCents: card.openingBalanceCents,
    today,
  }).totalCents
  const estimate = sumCents([model.marked.get(month) ?? 0, model.baseline])
  return Math.max(sumCents([current, model.missing.get(month) ?? 0]), estimate, 0)
}

/** O saldo do cartão com as parcelas que ainda vão cair: elas já prendem limite. */
function cardBalance(card: SimulationCard, today: LocalDate): Cents {
  return sumCents([
    card.openingBalanceCents,
    ...card.entries.map((e) => e.amountCents),
    ...pendingInstallments(card, today).map((m) => -m.cents),
  ])
}

/** Parcelas que ainda têm fatura pela frente, da que acaba primeiro para a última. */
export function installmentEndings(
  cards: readonly SimulationCard[],
  today: LocalDate,
): InstallmentEnding[] {
  const endings: InstallmentEnding[] = []
  for (const card of cards) {
    const current = statementOf(today, card.cycle).month
    const groups = new Map<string, SimulationEntry[]>()
    for (const entry of card.entries) {
      if (entry.installmentGroupId === null || entry.transferId !== null) continue
      groups.set(entry.installmentGroupId, [...(groups.get(entry.installmentGroupId) ?? []), entry])
    }
    const pendingUntil = new Map<string, YearMonth>()
    for (const { groupId, month } of pendingInstallments(card, today)) {
      if (month > (pendingUntil.get(groupId) ?? '')) pendingUntil.set(groupId, month)
    }
    for (const [groupId, entries] of groups) {
      const last = [...entries].sort((a, b) => a.occurredOn.localeCompare(b.occurredOn)).at(-1)
      if (last === undefined) continue
      const lastMonth = pendingUntil.get(groupId) ?? statementOf(last.occurredOn, card.cycle).month
      if (lastMonth < current) continue
      endings.push({
        groupId,
        cardId: card.id,
        description: entries.find((e) => e.description !== undefined)?.description ?? '',
        monthlyCents: Math.abs(last.amountCents),
        lastMonth,
      })
    }
  }
  return endings.sort(
    (a, b) => a.lastMonth.localeCompare(b.lastMonth) || a.groupId.localeCompare(b.groupId),
  )
}

interface SlackRun {
  months: SimulatedMonth[]
  minSlackCents: Cents | null
  tightestMonth: YearMonth | null
}

function runSlack(
  input: SimulationInput,
  plan: PurchasePlan,
  models: readonly CardModel[],
  average: { incomeCents: Cents; spentCents: Cents } | null,
): SlackRun {
  const targetId = input.source.kind === 'card' ? input.source.cardId : null
  const target = models.find((m) => m.card.id === targetId)
  const schedule = purchaseSchedule(plan, input.source, target?.card)
  const months: SimulatedMonth[] = []
  let minSlackCents: Cents | null = null
  let tightestMonth: YearMonth | null = null
  for (const { month, cents } of schedule) {
    const bills = models.map((m) => ({
      id: m.card.id,
      cents: projectedBill(m, month, input.today),
    }))
    const billCents =
      target === undefined ? 0 : (bills.find((b) => b.id === target.card.id)?.cents ?? 0)
    const parts = partsOf(input, month, average, sumCents(bills.map((b) => b.cents)))
    const slackCents =
      parts === null
        ? null
        : sumCents([parts.incomeCents, -parts.spentCents, -parts.billsCents, -cents])
    months.push({ month, billCents, purchaseCents: cents, slackCents, parts })
    if (slackCents !== null && (minSlackCents === null || slackCents < minSlackCents)) {
      minSlackCents = slackCents
      tightestMonth = month
    }
  }
  return { months, minSlackCents, tightestMonth }
}

function partsOf(
  { source, current, today }: SimulationInput,
  month: YearMonth,
  average: { incomeCents: Cents; spentCents: Cents } | null,
  billsCents: Cents,
): SlackParts | null {
  if (average === null) return null
  if (source.kind === 'cash' && current !== undefined && month === monthOf(today)) {
    return {
      basis: 'month',
      incomeCents: Math.max(current.incomeCents, average.incomeCents),
      spentCents: current.projectedCents,
      billsCents: 0,
    }
  }
  return { basis: 'average', ...average, billsCents }
}

function slackVerdict(minSlack: Cents, averageIncome: Cents): 'fits' | 'tight' | 'no_fit' {
  if (minSlack < 0) return 'no_fit'
  return minSlack * 100 < averageIncome * TIGHT_SLACK_PERCENT ? 'tight' : 'fits'
}

export function simulatePurchase(input: SimulationInput): Simulation {
  assertPlan(input.plan)
  const historyMonths = input.history.map((h) => h.month)
  const models = input.cards.map((card) => cardModel(card, historyMonths, input.today))
  const cardIds = new Set(input.cards.map((c) => c.id))
  if (input.source.kind === 'card' && !cardIds.has(input.source.cardId)) {
    throw new RangeError('cartão da simulação não está na lista de cartões')
  }

  // Receita e gasto fora do cartão: o pagamento da fatura é transferência e
  // já fica de fora; o gasto no cartão entra pelas faturas previstas.
  const past = input.history.map((h) => totalsOf(h.flows.filter((f) => !cardIds.has(f.accountId))))
  const averageIncomeCents = averageCents(past.map((p) => p.incomeCents))
  const averageSpentCents = averageCents(past.map((p) => p.spentCents))
  const incomeKnown = input.history.length > 0 && averageIncomeCents > 0
  const average = incomeKnown
    ? { incomeCents: averageIncomeCents, spentCents: averageSpentCents }
    : null

  const targetId = input.source.kind === 'card' ? input.source.cardId : null
  const target = input.cards.find((c) => c.id === targetId)
  const availableLimitCents =
    target === undefined || target.limitCents === null
      ? null
      : cardLimit(target.limitCents, cardBalance(target, input.today)).availableCents
  const overLimit = availableLimitCents !== null && input.plan.totalCents > availableLimitCents

  const run = runSlack(input, input.plan, models, average)
  const installmentCents = run.months[0]?.purchaseCents ?? input.plan.totalCents

  let verdict: Verdict
  let reason: NoFitReason | null = null
  if (overLimit) {
    verdict = 'no_fit'
    reason = 'limit'
  } else if (run.minSlackCents === null) {
    verdict = availableLimitCents === null ? 'unknown' : 'limit_only'
  } else {
    verdict = slackVerdict(run.minSlackCents, averageIncomeCents)
    if (verdict === 'no_fit') reason = 'slack'
  }

  let wait: WaitSuggestion | null = null
  if ((verdict === 'tight' || reason === 'slack') && average !== null) {
    for (let months = 1; months <= MAX_WAIT_MONTHS; months++) {
      const later = { ...input.plan, purchasedOn: addMonthsClamped(input.plan.purchasedOn, months) }
      const laterRun = runSlack(input, later, models, average)
      if (
        laterRun.minSlackCents !== null &&
        slackVerdict(laterRun.minSlackCents, averageIncomeCents) === 'fits'
      ) {
        wait = {
          months,
          firstMonth: laterRun.months[0]?.month ?? monthOf(later.purchasedOn),
          minSlackCents: laterRun.minSlackCents,
        }
        break
      }
    }
  }

  return {
    verdict,
    reason,
    installmentCents,
    months: run.months,
    minSlackCents: run.minSlackCents,
    tightestMonth: run.tightestMonth,
    averageIncomeCents,
    historyMonths: input.history.length,
    averageMonths: historyMonths,
    availableLimitCents,
    endings: installmentEndings(input.cards, input.today),
    wait,
  }
}
