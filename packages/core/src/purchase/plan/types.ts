/**
 * Contratos dos planos de compra (ADR 0042): o que entra, o que sai e o que as
 * telas, o bot e o Financin mostram. Um plano é um desejo da geladeira (ADR
 * 0026) com os detalhes que faltavam para responder "quanto custa de verdade",
 * "vale a pena?" e "quando dá?".
 *
 * Dinheiro em centavos inteiros (regra 1). Taxas em pontos-base (1% = 100).
 */
import type { InsightsInput } from '../../insights/input.ts'
import type { YearMonth } from '../../ledger/month.ts'
import type { Cents } from '../../money.ts'
import type { LocalDate } from '../../time.ts'

export const PLAN_KINDS = [
  'car',
  'motorcycle',
  'trip',
  'electronics',
  'home_item',
  'course',
  'property',
  'generic',
] as const
export type PlanKind = (typeof PLAN_KINDS)[number]

export const PRICE_SOURCES = ['typed', 'fipe', 'store', 'quote'] as const
/** typed = a pessoa disse; fipe = ela olhou no site da Fipe; store = loja; quote = orçamento. */
export type PriceSource = (typeof PRICE_SOURCES)[number]

export interface PlanPrice {
  cents: Cents
  source: PriceSource
  /** O dia em que o preço valia. */
  asOf: LocalDate
}

export const COST_LINE_IDS = [
  'trip_buffer',
  'vehicle_tax',
  'licensing',
  'insurance',
  'fuel',
  'maintenance',
  'depreciation',
  'replaced',
] as const
export type CostLineId = (typeof COST_LINE_IDS)[number]

export interface PlanDetails {
  /** Veículo: 0 km ou usado. */
  condition?: 'new' | 'used'
  modelYear?: number
  kmPerMonth?: number
  /** Consumo em décimos de km por litro (11,5 km/l = 115). */
  kmPerLiterTenths?: number
  fuelPricePerLiterCents?: Cents
  /** Quanto o preço sobe por ano; sem isso, vale o padrão do tipo. */
  priceGrowthYearlyBp?: number
  /**
   * Custos que a pessoa corrigiu, em centavos: por mês nas linhas mensais, no
   * total nas que se pagam uma vez. `replaced` é o gasto de hoje que some (o
   * app de corrida, quando compra o carro), sempre positivo.
   */
  costs?: Partial<Record<CostLineId, Cents>>
}

export type PaymentOffer =
  | { mode: 'card'; installments: number; totalCents: Cents }
  | { mode: 'financing'; downPaymentCents: Cents; monthlyRateBp: number; months: number }
  | { mode: 'consortium'; feeBp: number; months: number }

export interface PlanInput {
  id: string
  title: string
  kind: PlanKind
  /** 1 = o primeiro da fila. Empate: a ordem da lista. */
  priority: number
  /** null = ainda sem preço: o app pergunta, nunca inventa. */
  price: PlanPrice | null
  /** Até quando a pessoa quer; null = sem data. */
  targetMonth: YearMonth | null
  /** true = a data não muda (férias marcadas). */
  targetIsFirm: boolean
  /** Quanto entra vendendo o antigo. */
  tradeInCents: Cents
  /** Já guardado fora das contas do app. */
  savedElsewhereCents: Cents
  /** Já separado para este plano dentro das contas do app. */
  depositedCents: Cents
  /** Quanto a pessoa escolheu guardar por mês; null = não escolheu. */
  chosenMonthlyCents: Cents | null
  details: PlanDetails
  /** Formas de pagar que a pessoa recebeu; vazio = o app usa médias e avisa. */
  offers: readonly PaymentOffer[]
}

export interface PlanSettings {
  /** Reserva de emergência, em meses de gasto. null = 3, ou 6 com renda irregular. */
  reserveMonths: number | null
  /** Renda e gasto por mês ditos pela pessoa; null = usa o histórico. */
  incomeCents: Cents | null
  spendingCents: Cents | null
  /** UF do veículo, para o IPVA. */
  state: string
}

export interface PlansInput {
  insights: InsightsInput
  plans: readonly PlanInput[]
  settings: PlanSettings
  /**
   * Lançamentos a mais do que a vida de sempre, como a compra em teste: saem do
   * bolso, mas não gastam o que já se esperava gastar no resto do mês.
   */
  extraIds?: ReadonlySet<string>
}

// ---------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------

export interface CostSource {
  name: string
  url: string
  asOf: string
}

export interface CostLine {
  id: CostLineId
  label: string
  when: 'once' | 'monthly'
  /** Positivo soma ao custo; `replaced` vem negativo. */
  cents: Cents
  /** false = pesa no custo, mas não sai da conta (desvalorização). */
  cash: boolean
  /** user = a pessoa informou; assumption = suposição do app, para mostrar como tal. */
  basis: 'user' | 'assumption'
  /** Como a suposição foi feita, em uma frase. */
  note: string
  source: CostSource | null
}

export interface PlanCost {
  priceCents: Cents
  lines: CostLine[]
  /** Preço + o que se paga uma vez. */
  upfrontCents: Cents
  /** O que passa a sair da conta por mês (pode ser negativo se substituir gasto). */
  monthlyCashCents: Cents
  /** O custo cheio por mês, com a desvalorização. */
  monthlyTotalCents: Cents
  /** O primeiro ano inteiro: compra + 12 meses. */
  firstYearCents: Cents
  /** Custos conhecidos que ficaram de fora por falta de número confiável. */
  notIncluded: string[]
}

export type Verdict =
  /** Falta um dado sem o qual não há resposta. */
  | 'need_data'
  /** Dá agora, inclusive no cenário conservador. */
  | 'buy_now'
  /** Dá agora no cenário provável, mas um mês ruim aperta. */
  | 'buy_careful'
  /** Espera até `month`. */
  | 'wait'
  /** Esse preço não; até `cheaper.cents`, sim. */
  | 'cheaper'
  | 'not_recommended'

export type ScenarioId = 'tight' | 'likely' | 'conservative'

export interface ScenarioResult {
  /** null = não chega em 10 anos. */
  month: YearMonth | null
  /** 0 = agora ou até o fim deste mês. */
  monthsAway: number | null
  /** true = dá hoje, sem esperar nada entrar. */
  today: boolean
  /** O que precisa ter na mão nesse mês (preço corrigido + custos − venda do antigo). */
  neededCents: Cents | null
  /** O que sobra livre nas contas logo depois da compra. */
  leftAfterCents: Cents | null
  /** Folga do mês mais apertado do ano seguinte. */
  slackAfterCents: Cents | null
}

export type Reason =
  | { code: 'no_price' }
  | { code: 'no_income' }
  | { code: 'no_spending' }
  | { code: 'overdue_card'; cents: Cents }
  | { code: 'card_over_limit'; cents: Cents }
  | { code: 'no_surplus'; incomeCents: Cents; spendingCents: Cents }
  /** Custa costCents por mês, sobra slackCents hoje, e o app quer manter keepCents livres. */
  | { code: 'monthly_cost'; costCents: Cents; slackCents: Cents; keepCents: Cents }
  | { code: 'reserve_gap'; haveCents: Cents; needCents: Cents; months: number }
  | { code: 'price_outruns_saving'; growthCents: Cents; savingCents: Cents }
  | { code: 'higher_priority'; planIds: string[] }
  | { code: 'misses_target'; target: YearMonth; month: YearMonth | null }
  | { code: 'too_far'; months: number | null }
  | { code: 'bad_month_breaks' }
  | { code: 'small_purchase' }
  | { code: 'reserve_kept'; leftCents: Cents; months: number }
  | { code: 'slack_kept'; slackCents: Cents }
  | { code: 'income_shift'; fromCents: Cents; toCents: Cents }

export type ConfidenceIssue =
  | { code: 'short_history'; months: number }
  | { code: 'irregular_income' }
  | { code: 'stale_price'; days: number }
  | { code: 'estimated_costs'; cents: Cents }
  | { code: 'stale_data'; days: number }
  | { code: 'saved_exceeds_cash'; cents: Cents }
  | { code: 'user_numbers' }

export interface Confidence {
  level: 'high' | 'medium' | 'low'
  issues: ConfidenceIssue[]
}

/**
 * O que adianta a data, contra o cenário provável. `monthsGained` null = hoje
 * não há data, e com isto passa a haver.
 */
export type Lever =
  | {
      type: 'cut_category'
      categoryId: string
      /** Quanto cortar por mês. */
      cents: Cents
      month: YearMonth
      monthsGained: number | null
    }
  | { type: 'extra_monthly'; cents: Cents; month: YearMonth; monthsGained: number | null }
  /** Quanto precisaria entrar hoje, de uma vez, para dar agora. */
  | { type: 'lump_sum'; cents: Cents; month: YearMonth; monthsGained: number | null }
  | {
      type: 'use_other_plan'
      planId: string
      cents: Cents
      month: YearMonth
      monthsGained: number | null
    }

export interface Contribution {
  /** Quanto já dá para separar hoje sem mexer na reserva. */
  setAsideNowCents: Cents
  /** Quanto guardar por mês para chegar na data do cenário provável. */
  suggestedCents: Cents | null
  /**
   * Quanto mais deixar por mês nas contas até a reserva ficar inteira. A data
   * conta com as duas partes; zero = a reserva já está de pé.
   */
  toReserveCents: Cents
  /** O mês em que começa a guardar (depois dos planos da frente). */
  startsIn: YearMonth
  chosenCents: Cents | null
  /** Com o valor escolhido, o mês em que o dinheiro separado completa. */
  chosenReaches: YearMonth | null
}

/**
 * "De onde vem essa conta": comprar hoje, parcela por parcela, no dia mais apertado
 * deste mês. leftCents = bank − debt − guarded + incomeLeft − monthRest − upfront.
 */
export interface PlanAccount {
  bankCents: Cents
  cardDebtCents: Cents
  /** Separado para os outros planos. */
  guardedCents: Cents
  /** Entra e sai até o fim do mês; zero quando o dia mais apertado é hoje. */
  monthIncomeCents: Cents
  monthRestCents: Cents
  /** A compra com os custos, menos a venda do antigo e o guardado fora. */
  upfrontCents: Cents
  leftCents: Cents
  reserveMonths: number
  /** O gasto típico de um mês. */
  spendingCents: Cents
  /** O custo que a compra cria por mês: também entra na reserva. */
  monthlyCostCents: Cents
  reserveCents: Cents
}

export interface PlanProgress {
  savedCents: Cents
  neededCents: Cents
  /** 0 a 100, sem passar. */
  percent: number
}

export interface PaymentOption {
  mode: 'cash' | 'card' | 'financing' | 'consortium'
  upfrontCents: Cents
  monthlyCents: Cents
  months: number
  totalCents: Cents
  /** Quanto custa a mais que à vista. */
  extraCents: Cents
  /** Primeiro mês em que cabe sem aperto; null = não cabe em 10 anos ou não dá para saber. */
  month: YearMonth | null
  /** user = proposta que a pessoa informou; assumption = média pública. */
  basis: 'user' | 'assumption'
  /** Por que não tem data. */
  blockedBy: 'limit' | 'budget' | 'draw' | null
  source: CostSource | null
}

export interface TrailPoint {
  month: YearMonth
  /** Dinheiro livre para este plano: contas − dívida − outros planos − reserva. */
  freeCents: Cents
  neededCents: Cents
}

export type PlanQuestionId =
  'what' | 'price' | 'when' | 'trade_in' | 'insurance' | 'km' | 'replaced' | 'income' | 'spending'

export interface PlanQuestion {
  id: PlanQuestionId
  text: string
  answer: 'text' | 'money' | 'month' | 'number'
  /** true = sem ela não há resposta; false = melhora a estimativa. */
  required: boolean
  help: { label: string; url: string } | null
}

export interface PlanEvaluation {
  planId: string
  title: string
  kind: PlanKind
  verdict: Verdict
  /** O mês da recomendação (provável); null quando não há. */
  month: YearMonth | null
  /** Só em `cheaper`: até quanto dá, e em que mês. */
  cheaper: { cents: Cents; month: YearMonth } | null
  scenarios: Record<ScenarioId, ScenarioResult>
  /** Do mais importante para o menos. */
  reasons: Reason[]
  confidence: Confidence
  /** null = sem preço. */
  cost: PlanCost | null
  /** null = sem preço, sem renda ou sem gasto. */
  account: PlanAccount | null
  /** Até quanto dá para pagar sem aperto (à vista). */
  comfortable: { nowCents: Cents; in12MonthsCents: Cents; in24MonthsCents: Cents } | null
  contribution: Contribution | null
  progress: PlanProgress | null
  levers: Lever[]
  payments: PaymentOption[]
  /** Quanto o dinheiro da compra renderia em 12 meses, pela taxa dos ajustes. */
  opportunityYearCents: Cents | null
  trail: TrailPoint[]
  questions: PlanQuestion[]
}

export interface PlansEvaluation {
  /** Na ordem da fila. */
  plans: PlanEvaluation[]
  summary: {
    incomeCents: Cents | null
    spendingCents: Cents | null
    /** Contas menos a dívida do cartão, hoje. */
    cashCents: Cents
    reserveCents: Cents | null
    reserveMonths: number
    /** Soma do que está separado para os planos. */
    guardedCents: Cents
    historyMonths: number
    /** Os meses fechados de onde saem renda e gasto típicos. */
    months: YearMonth[]
  }
}
