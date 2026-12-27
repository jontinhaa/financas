/**
 * A recomendação dos planos de compra (ADR 0042). Regras fixas sobre os
 * números da pessoa: quem decide a resposta é este arquivo, nunca a IA.
 *
 * "Dá para comprar sem aperto" quer dizer, no cenário provável: paga, mantém a
 * reserva de emergência, não mexe no que está separado para outros planos e,
 * se a compra criar custo por mês, ainda sobra 10% da renda.
 */
import { averageCents } from '../../dashboard/flows.ts'
import { daysBetween } from '../../insights/context.ts'
import { monthOf, type YearMonth } from '../../ledger/month.ts'
import { assertCents, sumCents, type Cents } from '../../money.ts'
import { progressPercent } from '../../shares.ts'
import { growthBpOf, planCost, priceAfter } from './costs.ts'
import { fixedInstallment, offersFor, type OfferWithBasis } from './payment.ts'
import { pictureOf, type Picture } from './picture.ts'
import { planQuestions } from './questions.ts'
import {
  blockAt,
  buildTimeline,
  commit,
  firstFit,
  guard,
  HORIZON_POINTS,
  largest,
  marginAt,
  monthAt,
  monthsAwayAt,
  restOfMonth,
  slackAfter,
  smallest,
  type Load,
  type Timeline,
  type Tweak,
} from './timeline.ts'
import type {
  Confidence,
  ConfidenceIssue,
  Contribution,
  Lever,
  PaymentOption,
  PlanAccount,
  PlanEvaluation,
  PlanInput,
  PlansEvaluation,
  PlansInput,
  Reason,
  ScenarioId,
  ScenarioResult,
  TrailPoint,
  Verdict,
} from './types.ts'

/** Até quantos meses o app diz "espera"; depois disso, sugere outro caminho. */
export const MAX_RECOMMENDED_WAIT = 36
/** Compra de até este % da renda, sem custo mensal, não espera a reserva. */
export const SMALL_PURCHASE_PERCENT = 10
/** "Versão mais barata" só quando dá para pagar ao menos este % do preço. */
export const CHEAPER_MIN_PERCENT = 50
/** Preço mais velho que isto pede conferência. */
export const STALE_PRICE_DAYS = 60
/** Sem lançamento há mais que isto, o saldo do app pode estar velho. */
export const STALE_DATA_DAYS = 15
/** Quanto do gasto de uma categoria a dica de corte tira. */
const CUT_PERCENT = 20
const CUT_ROUNDING_CENTS = 1000
const CUT_MIN_CENTS = 2000
const CUT_CANDIDATES = 5
const CUT_SHOWN = 3
/** "Se entrar R$ X hoje" só com um valor possível: até tantas rendas. */
const LUMP_MAX_INCOMES = 6
/**
 * Um plano de trás pode passar na frente se atrasar o da frente em até isto.
 * Sem a tolerância, um fone de R$ 200 esperaria o carro.
 */
const QUEUE_TOLERANCE_MONTHS = 1
const TRAIL_MAX_MONTHS = 60

/** Arredonda para baixo num valor fácil de ler. */
export function roundDownPrice(cents: Cents): Cents {
  const step =
    cents < 100_000 ? 1000 : cents < 1_000_000 ? 10_000 : cents < 10_000_000 ? 50_000 : 100_000
  return Math.floor(cents / step) * step
}

const roundUp = (cents: Cents, step: Cents): Cents => Math.ceil(cents / step) * step

/** Um valor por mês fácil de lembrar: de R$ 10 em R$ 10, ou de R$ 1 nos pequenos. */
const friendly = (cents: Cents): Cents => roundUp(cents, cents >= 10_000 ? 1000 : 100)

interface Context {
  input: PlansInput
  picture: Picture
  /** Na ordem da fila. */
  queue: readonly PlanInput[]
  costContext: { state: string; today: string }
}

/** A compra à vista de um plano, por preço. */
function cashLoad(plan: PlanInput, priceCents: Cents, ctx: Context): Load {
  const cost = planCost(plan, priceCents, ctx.costContext)
  const upfrontCents = Math.max(
    sumCents([cost.upfrontCents, -plan.tradeInCents, -plan.savedElsewhereCents]),
    0,
  )
  const income = ctx.picture.income?.typicalCents ?? 0
  return {
    upfrontCents,
    monthlyCents: cost.monthlyCashCents,
    installmentCents: 0,
    installments: 0,
    small: cost.monthlyCashCents <= 0 && cost.upfrontCents * 100 <= income * SMALL_PURCHASE_PERCENT,
  }
}

function priceAt(plan: PlanInput, priceCents: Cents, point: number): Cents {
  return priceAfter(priceCents, growthBpOf(plan.kind, plan.details), monthsAwayAt(point))
}

/** O peso da compra em cada ponto (o preço anda), com memória. */
function loadsOf(plan: PlanInput, ctx: Context): (point: number) => Load {
  const price = plan.price?.cents ?? 0
  const seen = new Map<number, Load>()
  return (point) => {
    const key = monthsAwayAt(point)
    const found = seen.get(key)
    if (found !== undefined) return found
    const load = cashLoad(plan, priceAt(plan, price, point), ctx)
    seen.set(key, load)
    return load
  }
}

interface Seat {
  /** A linha do tempo como o plano a vê: com os da frente e o separado dos outros. */
  timeline: Timeline
  point: number | null
  /** Planos da frente que compram antes e seguram a fila. */
  ahead: { id: string; point: number }[]
}

interface WalkOptions {
  tweak?: Tweak
  /** Solta o que está separado para este plano. */
  release?: string
  /** Para neste plano: os de trás não interessam. */
  until?: string
  /** Ignora os planos da frente (para saber o quanto a fila pesa). */
  alone?: boolean
  /** Segura a fila nestes pontos, em vez de achar os deste cenário. */
  hold?: ReadonlyMap<string, number>
}

type Loads = ReadonlyMap<string, (point: number) => Load>

/** Percorre a fila num cenário e dá a cada plano o seu primeiro mês possível. */
function walk(
  ctx: Context,
  loads: Loads,
  scenario: ScenarioId,
  options: WalkOptions = {},
): Map<string, Seat> {
  const { picture, queue } = ctx
  // Fatura vencida vem antes de qualquer compra: o mais cedo é o fim do mês.
  const from = picture.overdueCents > 0 ? 1 : 0
  let base = buildTimeline(picture, scenario, ctx.costContext.today, options.tweak)
  const seats = new Map<string, Seat>()
  const ahead: { id: string; point: number }[] = []
  for (const plan of queue) {
    let timeline = base
    for (const other of queue) {
      if (other.id === plan.id || other.id === options.release) continue
      const bought = ahead.find((a) => a.id === other.id)?.point ?? null
      timeline = guard(timeline, other.depositedCents, bought)
    }
    const loadAt = loads.get(plan.id)
    const point =
      plan.price === null || loadAt === undefined ? null : firstFit(timeline, loadAt, from)
    seats.set(plan.id, { timeline, point, ahead: [...ahead] })
    if (options.until === plan.id) break
    const place = options.hold === undefined ? point : (options.hold.get(plan.id) ?? null)
    // Sonho distante não segura a fila: dele só se respeita o que já foi separado.
    if (
      options.alone !== true &&
      loadAt !== undefined &&
      place !== null &&
      monthsAwayAt(place) <= MAX_RECOMMENDED_WAIT
    ) {
      const held = Math.min(place + QUEUE_TOLERANCE_MONTHS, HORIZON_POINTS)
      base = commit(base, held, loadAt(held))
      ahead.push({ id: plan.id, point: held })
    }
  }
  return seats
}

/**
 * O conservador nunca chega antes do provável: a fila dele é outra (o da
 * frente pode não ter data), e isso não é motivo para adiantar.
 */
function notBefore(
  seats: Map<string, Seat>,
  likely: ReadonlyMap<string, number>,
): Map<string, Seat> {
  return new Map(
    [...seats].map(([id, seat]) => {
      const floor = likely.get(id)
      const point = floor === undefined || seat.point === null ? null : Math.max(seat.point, floor)
      return [id, { ...seat, point }]
    }),
  )
}

function scenarioResult(
  seat: Seat | undefined,
  loadAt: (point: number) => Load,
  today: string,
): ScenarioResult {
  if (seat === undefined || seat.point === null) {
    return {
      month: null,
      monthsAway: null,
      today: false,
      neededCents: null,
      leftAfterCents: null,
      slackAfterCents: null,
    }
  }
  const { timeline, point } = seat
  const load = loadAt(point)
  return {
    month: monthAt(today, point),
    monthsAway: monthsAwayAt(point),
    today: point === 0,
    neededCents: load.upfrontCents,
    leftAfterCents: sumCents([
      timeline.cash[point] ?? 0,
      -(timeline.guarded[point] ?? 0),
      -load.upfrontCents,
    ]),
    slackAfterCents: slackAfter(timeline, point, load),
  }
}

/** O maior preço que cabe sem aperto num ponto. */
function comfortableAt(plan: PlanInput, seat: Seat, point: number, ctx: Context): Cents {
  const { timeline } = seat
  const max = Math.max(
    sumCents([timeline.cash[point] ?? 0, plan.tradeInCents, plan.savedElsewhereCents]),
    0,
  )
  const found = largest(
    max,
    (price) => blockAt(timeline, point, cashLoad(plan, price, ctx)) === null,
  )
  return roundDownPrice(found ?? 0)
}

const NO_LOAD: Load = {
  upfrontCents: 0,
  monthlyCents: 0,
  installmentCents: 0,
  installments: 0,
  small: false,
}

function contributionOf(
  plan: PlanInput,
  seat: Seat,
  loadAt: (point: number) => Load,
  today: string,
): Contribution {
  const { timeline, point } = seat
  const load = loadAt(point ?? 0)
  const remaining = Math.max(sumCents([load.upfrontCents, -plan.depositedCents]), 0)
  // Livre de verdade: o que continua sobrando até a última compra da frente.
  let free = Number.MAX_SAFE_INTEGER
  for (let at = 0; at <= timeline.lastPurchase; at++) {
    free = Math.min(free, marginAt(timeline, 0, at, { ...NO_LOAD, small: load.small }))
  }
  const setAsideNowCents = Math.min(Math.max(free - plan.depositedCents, 0), remaining)
  const start =
    point === null ? 0 : Math.max(0, ...seat.ahead.map((a) => a.point).filter((p) => p < point))
  const chosen = plan.chosenMonthlyCents
  const chosenReaches =
    chosen === null
      ? null
      : reachedIn(plan.depositedCents, chosen, (at) => loadAt(at).upfrontCents, today)
  const wait = Math.max((point ?? 0) - start, 1)
  const forPlan = Math.max(remaining - setAsideNowCents, 0)
  // Tudo que falta juntar, com a reserva que a compra pede (custo mensal novo
  // aumenta a reserva). O que passa da parte do plano é da reserva: guardar só
  // a do plano e gastar o resto não chega na data.
  const missing = Math.max(-marginAt(timeline, start, start, load), 0)
  return {
    setAsideNowCents,
    suggestedCents: point === null ? null : friendly(Math.ceil(forPlan / wait)),
    toReserveCents: point === null ? 0 : friendly(Math.ceil(Math.max(missing - forPlan, 0) / wait)),
    startsIn: monthAt(today, start === 0 ? 0 : start + 1),
    chosenCents: chosen,
    chosenReaches,
  }
}

/** O primeiro mês em que o separado, crescendo `monthly` por mês, paga a compra. */
function reachedIn(
  deposited: Cents,
  monthly: Cents,
  neededAt: (point: number) => Cents,
  today: string,
): YearMonth | null {
  if (monthly <= 0) return null
  for (let at = 0; at <= HORIZON_POINTS; at++) {
    if (deposited + monthly * at >= neededAt(at)) return monthAt(today, at)
  }
  return null
}

/**
 * "E se eu guardar X por mês?" só para a data em que o dinheiro separado
 * completa. É leve: acompanha o dedo na tela sem refazer a avaliação inteira.
 * null = sem preço, sem valor ou mais de 10 anos.
 */
export function savingReaches(
  plan: PlanInput,
  monthlyCents: Cents,
  where: { state: string; today: string },
): YearMonth | null {
  const price = plan.price?.cents
  if (price === undefined) return null
  const neededAt = (point: number) =>
    Math.max(
      sumCents([
        planCost(plan, priceAt(plan, price, point), where).upfrontCents,
        -plan.tradeInCents,
        -plan.savedElsewhereCents,
      ]),
      0,
    )
  return reachedIn(plan.depositedCents, monthlyCents, neededAt, where.today)
}

const gained = (before: number | null, after: number): number | null =>
  before === null ? null : before - after

function leversOf(plan: PlanInput, seat: Seat, ctx: Context, loads: Loads): Lever[] {
  const { picture, queue } = ctx
  const { today } = ctx.costContext
  const loadAt = loads.get(plan.id)
  if (seat.point === 0 || loadAt === undefined) return []
  const before = seat.point
  const pointWith = (options: Omit<WalkOptions, 'until'>) =>
    walk(ctx, loads, 'likely', { ...options, until: plan.id }).get(plan.id)?.point ?? null
  const better = (after: number | null): after is number =>
    after !== null && (before === null || after < before)

  const cuts: Extract<Lever, { type: 'cut_category' }>[] = []
  for (const { categoryId, cents } of picture.flexible.slice(0, CUT_CANDIDATES)) {
    const cut = Math.floor((cents * CUT_PERCENT) / 100 / CUT_ROUNDING_CENTS) * CUT_ROUNDING_CENTS
    if (cut < CUT_MIN_CENTS) continue
    const after = pointWith({ tweak: { cutCents: cut } })
    if (!better(after)) continue
    cuts.push({
      type: 'cut_category',
      categoryId,
      cents: cut,
      month: monthAt(today, after),
      monthsGained: gained(before, after),
    })
  }
  cuts.sort((a, b) => a.month.localeCompare(b.month) || a.cents - b.cents)
  const levers: Lever[] = cuts.slice(0, CUT_SHOWN)

  // Guardar mais: para chegar na data que a pessoa quer; sem ela, 3 meses antes.
  const targetPoint = plan.targetMonth === null ? null : pointOf(plan.targetMonth, today)
  const goal =
    targetPoint !== null && (before === null || before > targetPoint)
      ? targetPoint
      : before === null
        ? 24
        : before > 4
          ? before - 3
          : null
  if (goal !== null && goal >= 1) {
    const extra = smallest((picture.income?.typicalCents ?? 0) * 2, (cents) => {
      const after = pointWith({ tweak: { extraMonthlyCents: cents } })
      return after !== null && after <= goal
    })
    if (extra !== null && extra > 0) {
      const cents = roundUp(extra, CUT_ROUNDING_CENTS)
      const after = pointWith({ tweak: { extraMonthlyCents: cents } })
      if (better(after)) {
        levers.push({
          type: 'extra_monthly',
          cents,
          month: monthAt(today, after),
          monthsGained: gained(before, after),
        })
      }
    }
  }

  // Um valor que entra hoje (13º, venda, presente) e resolve de uma vez.
  if (picture.overdueCents === 0 && averageCents(seat.timeline.slack.slice(2, 14)) > 0) {
    const load = loadAt(0)
    const enough = sumCents([
      load.upfrontCents,
      Math.max(-(seat.timeline.cash[0] ?? 0), 0),
      (seat.timeline.spending[0] ?? 0) * (seat.timeline.rules.reserveMonths + 24),
      seat.timeline.guarded[0] ?? 0,
      Math.max(load.monthlyCents, 0) * 36,
    ])
    const lump = smallest(enough, (cents) => pointWith({ tweak: { lumpCents: cents } }) === 0)
    const income = picture.income?.typicalCents ?? 0
    if (lump !== null && lump > 0 && lump <= income * LUMP_MAX_INCOMES) {
      levers.push({
        type: 'lump_sum',
        cents: roundUp(lump, CUT_ROUNDING_CENTS),
        month: monthOf(today),
        monthsGained: gained(before, 1),
      })
    }
  }

  const position = queue.findIndex((p) => p.id === plan.id)
  for (const other of queue.slice(position + 1)) {
    if (other.depositedCents <= 0) continue
    const after = pointWith({ release: other.id })
    if (!better(after)) continue
    levers.push({
      type: 'use_other_plan',
      planId: other.id,
      cents: other.depositedCents,
      month: monthAt(today, after),
      monthsGained: gained(before, after),
    })
  }
  return levers
}

/** O ponto do fim de um mês; mês que já passou vale o de hoje. */
function pointOf(month: YearMonth, today: string): number {
  const index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
  return Math.max(index(month) - index(today), 0) + 1
}

function paymentsOf(plan: PlanInput, seat: Seat, ctx: Context): PaymentOption[] {
  if (plan.price === null) return []
  const { picture } = ctx
  const { today } = ctx.costContext
  const from = picture.overdueCents > 0 ? 1 : 0
  const now = cashLoad(plan, plan.price.cents, ctx)
  const cost = planCost(plan, plan.price.cents, ctx.costContext)
  const extrasCents = sumCents([cost.upfrontCents, -cost.priceCents])
  const own = sumCents([plan.tradeInCents, plan.savedElsewhereCents])
  const cash: PaymentOption = {
    mode: 'cash',
    upfrontCents: now.upfrontCents,
    monthlyCents: 0,
    months: 0,
    totalCents: cost.upfrontCents,
    extraCents: 0,
    month: seat.point === null ? null : monthAt(today, seat.point),
    basis: 'user',
    blockedBy: seat.point === null ? 'budget' : null,
    source: null,
  }

  const option = ({ offer, basis, source }: OfferWithBasis): PaymentOption => {
    const priceNow = plan.price?.cents ?? 0
    if (offer.mode === 'consortium') {
      const total = Math.round((priceNow * (10000 + offer.feeBp)) / 10000)
      return {
        mode: 'consortium',
        upfrontCents: extrasCents,
        monthlyCents: Math.ceil(total / offer.months),
        months: offer.months,
        totalCents: sumCents([total, extrasCents]),
        extraCents: sumCents([total, -priceNow]),
        month: null,
        basis,
        // Depende de sorteio ou lance: pode sair no 1º mês ou no último.
        blockedBy: 'draw',
        source,
      }
    }
    const months = offer.mode === 'card' ? offer.installments : offer.months
    const terms = (price: Cents) => {
      if (offer.mode === 'card') {
        const total = Math.round((offer.totalCents * price) / Math.max(priceNow, 1))
        return { down: 0, monthly: Math.ceil(total / months), total }
      }
      const down = Math.min(offer.downPaymentCents, price)
      const monthly = fixedInstallment(price - down, offer.monthlyRateBp, months)
      return { down, monthly, total: sumCents([down, monthly * months]) }
    }
    const loadAt = (point: number): Load => {
      const price = priceAt(plan, priceNow, point)
      const { down, monthly } = terms(price)
      const at = cashLoad(plan, price, ctx)
      return {
        ...at,
        upfrontCents: Math.max(sumCents([down, extrasCents, -own]), 0),
        installmentCents: monthly,
        installments: months,
      }
    }
    const { down, monthly, total } = terms(priceNow)
    const overLimit =
      offer.mode === 'card' && picture.bestLimitCents !== null && total > picture.bestLimitCents
    const point = overLimit ? null : firstFit(seat.timeline, loadAt, from)
    return {
      mode: offer.mode,
      upfrontCents: Math.max(sumCents([down, extrasCents, -own]), 0),
      monthlyCents: monthly,
      months,
      totalCents: sumCents([total, extrasCents]),
      extraCents: sumCents([total, -priceNow]),
      month: point === null ? null : monthAt(today, point),
      basis,
      blockedBy: overLimit ? 'limit' : point === null ? 'budget' : null,
      source,
    }
  }
  return [cash, ...offersFor(plan.kind, plan.price.cents, plan.offers, picture.hasCard).map(option)]
}

function confidenceOf(plan: PlanInput, estimatedMonthlyCents: Cents, ctx: Context): Confidence {
  const { picture, queue } = ctx
  const { today } = ctx.costContext
  const issues: ConfidenceIssue[] = []
  let level = 2
  const historyMatters = !(picture.incomeIsStated && picture.spendingIsStated)
  if (historyMatters && picture.months.length < 6) {
    issues.push({ code: 'short_history', months: picture.months.length })
    level = picture.months.length < 3 ? 0 : 1
  }
  if (picture.incomeIsStated || picture.spendingIsStated) {
    issues.push({ code: 'user_numbers' })
    if (picture.months.length < 3) level = Math.min(level, 1)
  }
  if (picture.irregularIncome) {
    issues.push({ code: 'irregular_income' })
    level -= 1
  }
  if (plan.price !== null) {
    const days = daysBetween(plan.price.asOf, today)
    if (days > STALE_PRICE_DAYS) {
      issues.push({ code: 'stale_price', days })
      level -= 1
    }
  }
  const income = picture.income?.typicalCents ?? 0
  if (estimatedMonthlyCents > 0 && estimatedMonthlyCents * 100 >= income * 5) {
    issues.push({ code: 'estimated_costs', cents: estimatedMonthlyCents })
    level -= 1
  }
  if (picture.daysSinceLastEntry !== null && picture.daysSinceLastEntry > STALE_DATA_DAYS) {
    issues.push({ code: 'stale_data', days: picture.daysSinceLastEntry })
    level -= 1
  }
  const saved = sumCents(queue.map((p) => p.depositedCents))
  if (saved > Math.max(picture.bankCents, 0)) {
    issues.push({
      code: 'saved_exceeds_cash',
      cents: sumCents([saved, -Math.max(picture.bankCents, 0)]),
    })
    level -= 1
  }
  return { level: level >= 2 ? 'high' : level === 1 ? 'medium' : 'low', issues }
}

interface Decision {
  verdict: Verdict
  month: YearMonth | null
  cheaper: PlanEvaluation['cheaper']
}

function decide(
  plan: PlanInput,
  points: Record<ScenarioId, number | null>,
  deadline: { cents: Cents; month: YearMonth },
  today: string,
): Decision {
  const { likely, conservative } = points
  if (likely === 0) {
    const verdict = conservative === 0 ? 'buy_now' : 'buy_careful'
    return { verdict, month: monthOf(today), cheaper: null }
  }
  const late =
    plan.targetIsFirm &&
    plan.targetMonth !== null &&
    (likely === null || likely > pointOf(plan.targetMonth, today))
  if (likely !== null && !late && monthsAwayAt(likely) <= MAX_RECOMMENDED_WAIT) {
    return { verdict: 'wait', month: monthAt(today, likely), cheaper: null }
  }
  const price = plan.price?.cents ?? 0
  return deadline.cents * 100 >= price * CHEAPER_MIN_PERCENT
    ? { verdict: 'cheaper', month: null, cheaper: deadline }
    : { verdict: 'not_recommended', month: null, cheaper: null }
}

/** Comprar hoje, no pior dia deste mês: hoje mesmo ou o fim dele. */
function accountOf({ timeline }: Seat, load: Load, { picture }: Context): PlanAccount {
  const rules = timeline.rules
  const spendingCents = timeline.spending[0] ?? 0
  const monthlyCostCents = Math.max(load.monthlyCents, 0)
  const tight = (timeline.slack[1] ?? 0) - monthlyCostCents < 0
  const guardedCents = timeline.guarded[0] ?? 0
  const monthRestCents = tight
    ? sumCents([
        restOfMonth(picture, spendingCents, false, 0),
        picture.committed.get(timeline.months[1] ?? '') ?? 0,
        monthlyCostCents,
      ])
    : 0
  const monthIncomeCents = tight
    ? Math.max(sumCents([timeline.incomeCents, -picture.incomeSoFarCents]), 0)
    : 0
  return {
    bankCents: picture.bankCents,
    cardDebtCents: picture.cardDebtCents,
    guardedCents,
    monthIncomeCents,
    monthRestCents,
    upfrontCents: load.upfrontCents,
    leftCents: sumCents([
      picture.bankCents,
      -picture.cardDebtCents,
      -guardedCents,
      monthIncomeCents,
      -monthRestCents,
      -load.upfrontCents,
    ]),
    reserveMonths: rules.reserveMonths,
    spendingCents,
    monthlyCostCents,
    reserveCents: load.small
      ? 0
      : rules.reserveMonths * sumCents([spendingCents, monthlyCostCents]),
  }
}

function reasonsOf(
  plan: PlanInput,
  seat: Seat,
  decision: Decision,
  loadAt: (point: number) => Load,
  alonePoint: number | null,
  ctx: Context,
): Reason[] {
  const { picture } = ctx
  const { today } = ctx.costContext
  const { timeline, point } = seat
  const reasons: Reason[] = []
  const income = picture.income?.typicalCents ?? 0
  const spending = picture.spending?.typicalCents ?? 0
  const months = timeline.rules.reserveMonths
  const now = loadAt(0)

  if (picture.overdueCents > 0) reasons.push({ code: 'overdue_card', cents: picture.overdueCents })
  if (picture.overLimitCents > 0) {
    reasons.push({ code: 'card_over_limit', cents: picture.overLimitCents })
  }
  if (point === 0) {
    if (now.small) reasons.push({ code: 'small_purchase' })
    else {
      reasons.push({
        code: 'reserve_kept',
        leftCents: sumCents([
          timeline.cash[0] ?? 0,
          -(timeline.guarded[0] ?? 0),
          -now.upfrontCents,
        ]),
        months,
      })
    }
    if (now.monthlyCents > 0) {
      reasons.push({ code: 'slack_kept', slackCents: slackAfter(timeline, 0, now) })
    }
    if (decision.verdict === 'buy_careful') reasons.push({ code: 'bad_month_breaks' })
  } else {
    const at = point ?? 13
    // A sobra típica do próximo ano, sem a compra.
    const typicalSlack = averageCents(timeline.slack.slice(2, 14))
    if (typicalSlack <= 0) {
      reasons.push({ code: 'no_surplus', incomeCents: income, spendingCents: spending })
    }
    // Sem data, olha daqui a 1 ano; com data, o que segurava um mês antes.
    const block = blockAt(
      timeline,
      point === null ? at : point - 1,
      loadAt(point === null ? at : point - 1),
    )
    if (block === 'monthly') {
      reasons.push({
        code: 'monthly_cost',
        costCents: loadAt(at).monthlyCents,
        slackCents: Math.max(slackAfter(timeline, at, NO_LOAD), 0),
        keepCents: Math.ceil((income * timeline.rules.slackPercent) / 100),
      })
    }
    if (block === 'reserve' && !now.small) {
      const need = months * sumCents([spending, Math.max(now.monthlyCents, 0)])
      reasons.push({
        code: 'reserve_gap',
        haveCents: accountOf(seat, now, ctx).leftCents,
        needCents: need,
        months,
      })
    }
    if (point === null && typicalSlack > 0 && block === 'reserve') {
      const growth = averageCents(
        Array.from({ length: 12 }, (_, i) =>
          sumCents([loadAt(i + 2).upfrontCents, -loadAt(i + 1).upfrontCents]),
        ),
      )
      if (growth >= typicalSlack) {
        reasons.push({
          code: 'price_outruns_saving',
          growthCents: growth,
          savingCents: typicalSlack,
        })
      }
    }
    if (
      seat.ahead.length > 0 &&
      (point === null ? alonePoint !== null : (alonePoint ?? point) < point)
    ) {
      reasons.push({ code: 'higher_priority', planIds: seat.ahead.map((a) => a.id) })
    }
    if (point === null || monthsAwayAt(point) > MAX_RECOMMENDED_WAIT) {
      reasons.push({ code: 'too_far', months: point === null ? null : monthsAwayAt(point) })
    }
  }
  if (plan.targetMonth !== null && (point === null || point > pointOf(plan.targetMonth, today))) {
    const miss: Reason = {
      code: 'misses_target',
      target: plan.targetMonth,
      month: point === null ? null : monthAt(today, point),
    }
    // Data marcada é o que decide; data de desejo é só um aviso.
    if (plan.targetIsFirm) reasons.unshift(miss)
    else reasons.push(miss)
  }
  if (picture.incomeShift !== null) reasons.push({ code: 'income_shift', ...picture.incomeShift })
  return reasons
}

function trailOf(seat: Seat, loadAt: (point: number) => Load): TrailPoint[] {
  const { timeline, point } = seat
  const until = Math.min(Math.max((point ?? 24) + 6, 13), TRAIL_MAX_MONTHS)
  return Array.from({ length: until }, (_, index) => {
    const at = index + 1
    const load = loadAt(at)
    return {
      month: timeline.months[at] ?? '',
      freeCents: marginAt(timeline, at, at, { ...load, upfrontCents: 0 }),
      neededCents: load.upfrontCents,
    }
  })
}

const EMPTY_SCENARIO: ScenarioResult = {
  month: null,
  monthsAway: null,
  today: false,
  neededCents: null,
  leftAfterCents: null,
  slackAfterCents: null,
}

function assertPlan(plan: PlanInput): void {
  assertCents(plan.depositedCents, 'separado')
  assertCents(plan.savedElsewhereCents, 'guardado fora')
  assertCents(plan.tradeInCents, 'venda do antigo')
  if (plan.depositedCents < 0 || plan.savedElsewhereCents < 0 || plan.tradeInCents < 0) {
    throw new RangeError('valores guardados não podem ser negativos')
  }
  if (plan.price !== null) {
    assertCents(plan.price.cents, 'preço')
    if (plan.price.cents <= 0) throw new RangeError('o preço precisa ser positivo')
  }
}

/** Sem preço, sem renda ou sem gasto: o que dá para dizer e o que perguntar. */
function withoutAnswer(plan: PlanInput, seat: Seat | null, ctx: Context): PlanEvaluation {
  const { picture } = ctx
  const reasons: Reason[] = []
  if (plan.price === null) reasons.push({ code: 'no_price' })
  if (picture.income === null) reasons.push({ code: 'no_income' })
  if (picture.spending === null) reasons.push({ code: 'no_spending' })
  return {
    planId: plan.id,
    title: plan.title,
    kind: plan.kind,
    verdict: 'need_data',
    month: null,
    cheaper: null,
    scenarios: { tight: EMPTY_SCENARIO, likely: EMPTY_SCENARIO, conservative: EMPTY_SCENARIO },
    reasons,
    confidence: confidenceOf(plan, 0, ctx),
    cost: plan.price === null ? null : planCost(plan, plan.price.cents, ctx.costContext),
    account: null,
    comfortable: seat === null ? null : comfortableOf(plan, seat, ctx),
    contribution: null,
    progress: null,
    levers: [],
    payments: [],
    opportunityYearCents: null,
    trail: [],
    questions: planQuestions(plan, {
      income: picture.income === null,
      spending: picture.spending === null,
    }),
  }
}

function comfortableOf(plan: PlanInput, seat: Seat, ctx: Context) {
  const from = ctx.picture.overdueCents > 0 ? 1 : 0
  return {
    nowCents: comfortableAt(plan, seat, from, ctx),
    in12MonthsCents: comfortableAt(plan, seat, 13, ctx),
    in24MonthsCents: comfortableAt(plan, seat, 25, ctx),
  }
}

export function evaluatePlans(input: PlansInput): PlansEvaluation {
  input.plans.forEach(assertPlan)
  const picture = pictureOf(input.insights, input.settings, input.extraIds)
  const queue = input.plans
    .map((plan, index) => ({ plan, index }))
    .sort((a, b) => a.plan.priority - b.plan.priority || a.index - b.index)
    .map(({ plan }) => plan)
  const { today } = input.insights
  const ctx: Context = {
    input,
    picture,
    queue,
    costContext: { state: input.settings.state, today },
  }
  const measurable = picture.income !== null && picture.spending !== null
  const summary: PlansEvaluation['summary'] = {
    incomeCents: picture.income?.typicalCents ?? null,
    spendingCents: picture.spending?.typicalCents ?? null,
    cashCents: sumCents([picture.bankCents, -picture.cardDebtCents]),
    reserveCents:
      picture.spending === null ? null : picture.spending.typicalCents * picture.reserveMonths,
    reserveMonths: picture.reserveMonths,
    guardedCents: sumCents(queue.map((p) => p.depositedCents)),
    historyMonths: picture.months.length,
    months: picture.months,
  }
  if (!measurable) {
    return { plans: queue.map((plan) => withoutAnswer(plan, null, ctx)), summary }
  }

  const loads: Loads = new Map(
    queue.filter((p) => p.price !== null).map((p) => [p.id, loadsOf(p, ctx)]),
  )
  const likely = walk(ctx, loads, 'likely')
  const hold = new Map(
    [...likely].flatMap(([id, seat]) => (seat.point === null ? [] : [[id, seat.point] as const])),
  )
  const seats = {
    // A mesma vida e a mesma fila do provável, só com exigência menor: nunca
    // dá uma data depois dele.
    tight: walk(ctx, loads, 'tight', { hold }),
    likely,
    conservative: notBefore(walk(ctx, loads, 'conservative'), hold),
  }
  const alone = walk(ctx, loads, 'likely', { alone: true })

  const plans = queue.map((plan): PlanEvaluation => {
    const seat = seats.likely.get(plan.id)
    const loadAt = loads.get(plan.id)
    if (seat === undefined || loadAt === undefined || plan.price === null) {
      return withoutAnswer(plan, seat ?? null, ctx)
    }
    const points = {
      tight: seats.tight.get(plan.id)?.point ?? null,
      likely: seat.point,
      conservative: seats.conservative.get(plan.id)?.point ?? null,
    }
    const comfortable = comfortableOf(plan, seat, ctx)
    // Com data marcada, o teto que vale é o do mês da data.
    const deadline =
      plan.targetIsFirm && plan.targetMonth !== null
        ? Math.min(pointOf(plan.targetMonth, today), HORIZON_POINTS)
        : 13
    const byDeadline =
      deadline === 13 ? comfortable.in12MonthsCents : comfortableAt(plan, seat, deadline, ctx)
    const decision = decide(
      plan,
      points,
      { cents: byDeadline, month: monthAt(today, deadline) },
      today,
    )
    const cost = planCost(plan, plan.price.cents, ctx.costContext)
    const estimated = sumCents(
      cost.lines
        .filter((l) => l.basis === 'assumption' && l.cash && l.when === 'monthly')
        .map((l) => l.cents),
    )
    const needed = loadAt(seat.point ?? 0).upfrontCents
    const saved = sumCents([plan.depositedCents, plan.savedElsewhereCents])
    const goal = sumCents([needed, plan.savedElsewhereCents])
    const scenario = (id: ScenarioId) => scenarioResult(seats[id].get(plan.id), loadAt, today)
    return {
      planId: plan.id,
      title: plan.title,
      kind: plan.kind,
      verdict: decision.verdict,
      month: decision.month,
      cheaper: decision.cheaper,
      scenarios: {
        tight: scenario('tight'),
        likely: scenario('likely'),
        conservative: scenario('conservative'),
      },
      reasons: reasonsOf(plan, seat, decision, loadAt, alone.get(plan.id)?.point ?? null, ctx),
      confidence: confidenceOf(plan, estimated, ctx),
      cost,
      account: accountOf(seat, loadAt(0), ctx),
      comfortable,
      contribution: contributionOf(plan, seat, loadAt, today),
      progress: {
        savedCents: saved,
        neededCents: goal,
        percent: Math.min(progressPercent(saved, goal), 100),
      },
      levers: leversOf(plan, seat, ctx, loads),
      payments: paymentsOf(plan, seat, ctx),
      opportunityYearCents: Math.round(
        (plan.price.cents * input.insights.settings.savingsYearlyRateBasisPoints) / 10000,
      ),
      trail: trailOf(seat, loadAt),
      questions: planQuestions(plan),
    }
  })
  return { plans, summary }
}
