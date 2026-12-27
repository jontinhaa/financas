/**
 * A linha do tempo dos planos (ADR 0042): quanto dinheiro haverá em cada mês
 * dos próximos anos, e em que ponto uma compra cabe.
 *
 * Pontos: 0 = hoje; 1 = fim deste mês; k = fim do mês de hoje + (k − 1).
 */
import { monthOf, shiftMonth, type YearMonth } from '../../ledger/month.ts'
import { sumCents, type Cents } from '../../money.ts'
import type { LocalDate } from '../../time.ts'
import { TIGHT_SLACK_PERCENT } from '../simulate.ts'
import type { Picture } from './picture.ts'
import type { ScenarioId } from './types.ts'

/** Até onde a procura vai: 10 anos. */
export const HORIZON_POINTS = 120
/** Depois da compra, quantos meses precisam continuar de pé. */
export const AFTER_MONTHS = 12

/** Mudança que a pessoa poderia fazer, para medir quanto a data anda. */
export interface Tweak {
  /** Gastar menos por mês. */
  cutCents?: Cents
  /** Guardar (ou ganhar) mais por mês, sem mudar o gasto. */
  extraMonthlyCents?: Cents
  /** Um valor que entra hoje. */
  lumpCents?: Cents
}

/** As regras de cada cenário: o quanto exigir para dizer que dá. */
export interface ScenarioRules {
  reserveMonths: number
  /** Folga mínima por mês depois da compra, em % da renda. */
  slackPercent: number
}

export function rulesOf(scenario: ScenarioId, picture: Picture): ScenarioRules {
  switch (scenario) {
    // Dá, mas no limite: 1 mês de reserva e nenhum mês no vermelho.
    case 'tight':
      return { reserveMonths: Math.min(1, picture.reserveMonths), slackPercent: 0 }
    case 'likely':
      return { reserveMonths: picture.reserveMonths, slackPercent: TIGHT_SLACK_PERCENT }
    // A vida já vem pior neste cenário: basta não ficar no vermelho.
    case 'conservative':
      return { reserveMonths: picture.reserveMonths, slackPercent: 0 }
  }
}

export interface Timeline {
  months: YearMonth[]
  /** Dinheiro nas contas menos a dívida do cartão, no ponto. */
  cash: Cents[]
  /** O que sobra no mês que termina no ponto. */
  slack: Cents[]
  /** Separado para outros planos: não se toca. */
  guarded: Cents[]
  /** Gasto do mês, a base da reserva. */
  spending: Cents[]
  incomeCents: Cents
  rules: ScenarioRules
  /** O último ponto em que um plano da frente compra. */
  lastPurchase: number
}

const LENGTH = HORIZON_POINTS + AFTER_MONTHS + 1

export function monthAt(today: LocalDate, point: number): YearMonth {
  return shiftMonth(monthOf(today), Math.max(point - 1, 0))
}

/** Meses de espera até o ponto: hoje e o fim deste mês valem 0. */
export const monthsAwayAt = (point: number): number => Math.max(point - 1, 0)

/** O que falta gastar neste mês, fora as parcelas. No conservador, o pior dos dois jeitos. */
export function restOfMonth(picture: Picture, spent: Cents, bad: boolean, cutCents: Cents): Cents {
  const left = Math.max(spent - picture.spentSoFarCents, 0)
  if (picture.monthRestCents === null) return left
  const rest = Math.max(picture.monthRestCents - cutCents, 0)
  return bad ? Math.max(rest, left) : rest
}

export function buildTimeline(
  picture: Picture,
  scenario: ScenarioId,
  today: LocalDate,
  tweak: Tweak = {},
): Timeline {
  const { income, spending } = picture
  if (income === null || spending === null) {
    throw new RangeError('linha do tempo sem renda ou sem gasto')
  }
  const bad = scenario === 'conservative'
  const incomeCents = bad ? income.lowCents : income.typicalCents
  const base = Math.max(
    (bad ? spending.highCents : spending.typicalCents) - (tweak.cutCents ?? 0),
    0,
  )
  const extra = tweak.extraMonthlyCents ?? 0
  const months: YearMonth[] = []
  const slack: Cents[] = []
  const cash: Cents[] = []
  let running = sumCents([picture.bankCents, -picture.cardDebtCents, tweak.lumpCents ?? 0])
  for (let point = 0; point < LENGTH; point++) {
    const month = monthAt(today, point)
    const spent = Math.max(base, picture.scheduled.get(month) ?? 0)
    const parcels = picture.committed.get(month) ?? 0
    let left = 0
    if (point === 1) {
      // O resto deste mês: o que falta entrar e o que falta gastar.
      left = sumCents([
        Math.max(incomeCents - picture.incomeSoFarCents, 0),
        -restOfMonth(picture, spent, bad, tweak.cutCents ?? 0),
        -parcels,
        extra,
      ])
    } else if (point > 1) {
      // No conservador, a parcela que acaba dá lugar a outra, como tem sido.
      const renewed = bad ? Math.max(parcels, picture.installmentsTypicalCents) : parcels
      left = sumCents([incomeCents, -spent, -renewed, extra])
    }
    running = sumCents([running, left])
    months.push(month)
    slack.push(left)
    cash.push(running)
  }
  return {
    months,
    cash,
    slack,
    guarded: months.map(() => 0),
    spending: months.map(() => base),
    incomeCents,
    rules: rulesOf(scenario, picture),
    lastPurchase: 0,
  }
}

/** O peso de uma compra feita num ponto. */
export interface Load {
  /** Sai das contas na hora (já sem a venda do antigo e o guardado fora). */
  upfrontCents: Cents
  /** Passa a sair todo mês, para sempre. */
  monthlyCents: Cents
  /** Parcela do pagamento e quantas são. */
  installmentCents: Cents
  installments: number
  /** Compra pequena: não espera a reserva completa. */
  small: boolean
}

const paidBy = (load: Load, months: number): Cents =>
  load.monthlyCents * months + load.installmentCents * Math.min(months, load.installments)

/** Quanto precisa ficar nas contas num ponto, com a compra já feita. */
function reserveAt(tl: Timeline, point: number, load: Load): Cents {
  if (load.small) return 0
  return (
    tl.rules.reserveMonths * sumCents([tl.spending[point] ?? 0, Math.max(load.monthlyCents, 0)])
  )
}

/** O que sobra acima da reserva num ponto `at`, com a compra feita em `point`. */
export function marginAt(tl: Timeline, point: number, at: number, load: Load): Cents {
  return sumCents([
    tl.cash[at] ?? 0,
    -(tl.guarded[at] ?? 0),
    -load.upfrontCents,
    -paidBy(load, at - point),
    -reserveAt(tl, at, load),
  ])
}

function lastChecked(tl: Timeline, point: number): number {
  return Math.min(Math.max(point + AFTER_MONTHS, tl.lastPurchase), LENGTH - 1)
}

/** A menor folga mensal do ano depois da compra. */
export function slackAfter(tl: Timeline, point: number, load: Load): Cents {
  let min: Cents | null = null
  // O ponto 1 é só o resto deste mês: não serve para medir um mês cheio.
  for (let at = Math.max(point + 1, 2); at <= point + AFTER_MONTHS && at < LENGTH; at++) {
    const parcel = at - point <= load.installments ? load.installmentCents : 0
    const left = sumCents([tl.slack[at] ?? 0, -load.monthlyCents, -parcel])
    if (min === null || left < min) min = left
  }
  return min ?? 0
}

export type Block = 'reserve' | 'monthly'

/**
 * Por que a compra não cabe no ponto; null = cabe. Cabe quando:
 *
 * 1. paga a compra e, em todos os meses seguintes (12, ou até a última compra
 *    dos planos da frente), as contas ficam acima da reserva, sem tocar no que
 *    está separado para outros planos;
 * 2. se a compra cria um custo por mês, o mês continua sobrando a folga
 *    mínima. Compra sem custo mensal não passa por esta regra: quem tem o
 *    dinheiro guardado não precisa de sobra mensal para gastar uma parte dele.
 */
export function blockAt(tl: Timeline, point: number, load: Load): Block | null {
  if (load.monthlyCents > 0 || load.installmentCents > 0) {
    const needed = Math.ceil((tl.incomeCents * tl.rules.slackPercent) / 100)
    if (slackAfter(tl, point, load) < needed) return 'monthly'
  }
  for (let at = point; at <= lastChecked(tl, point); at++) {
    if (marginAt(tl, point, at, load) < 0) return 'reserve'
  }
  return null
}

/** O primeiro ponto em que cabe, a partir de `from`; null = não chega em 10 anos. */
export function firstFit(tl: Timeline, loadAt: (point: number) => Load, from = 0): number | null {
  for (let point = from; point <= HORIZON_POINTS; point++) {
    if (blockAt(tl, point, loadAt(point)) === null) return point
  }
  return null
}

/** Reserva o dinheiro de um plano que ainda não comprou. */
export function guard(tl: Timeline, cents: Cents, until: number | null): Timeline {
  if (cents <= 0) return tl
  return {
    ...tl,
    guarded: tl.guarded.map((g, at) => (until === null || at < until ? sumCents([g, cents]) : g)),
  }
}

/** A linha do tempo com a compra de um plano da frente já feita. */
export function commit(tl: Timeline, point: number, load: Load): Timeline {
  return {
    ...tl,
    cash: tl.cash.map((c, at) =>
      at < point ? c : sumCents([c, -load.upfrontCents, -paidBy(load, at - point)]),
    ),
    slack: tl.slack.map((s, at) => (at <= point ? s : sumCents([s, -load.monthlyCents]))),
    spending: tl.spending.map((s, at) =>
      at < point ? s : Math.max(sumCents([s, load.monthlyCents]), 0),
    ),
    lastPurchase: Math.max(tl.lastPurchase, point),
  }
}

/** O maior valor em [0, max] que ainda passa no teste (o teste piora quando o valor sobe). */
export function largest(max: Cents, passes: (cents: Cents) => boolean): Cents | null {
  if (!passes(0)) return null
  if (passes(max)) return max
  let low = 0
  let high = max
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (passes(middle)) low = middle
    else high = middle
  }
  return low
}

/** O menor valor em [0, max] que passa no teste (o teste melhora quando o valor sobe). */
export function smallest(max: Cents, passes: (cents: Cents) => boolean): Cents | null {
  if (passes(0)) return 0
  if (!passes(max)) return null
  let low = 0
  let high = max
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (passes(middle)) high = middle
    else low = middle
  }
  return high
}
