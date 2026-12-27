/**
 * As falas dos planos (ADR 0042), num lugar só: app, bot e Financin usam o
 * mesmo texto. A IA não escreve nada disto: cada número vem da avaliação.
 *
 * Voz do ADR 0009: frase curta, com o número e o próximo passo, sem bronca. O
 * valor chega formatado pela UI (`money`).
 */
import { monthOf, type YearMonth } from '../../ledger/month.ts'
import { sumCents, type Cents } from '../../money.ts'
import { monthName } from '../../monitors/catalog.ts'
import type { LocalDate } from '../../time.ts'
import { percentFromBp } from '../texts.ts'
import type {
  ConfidenceIssue,
  Lever,
  PaymentOption,
  PlanEvaluation,
  PlansEvaluation,
  Reason,
} from './types.ts'

export interface PlanTextContext {
  today: LocalDate
  money: (cents: Cents) => string
  categoryName: (id: string) => string
  planTitle: (id: string) => string
}

/** Vai no fim de toda resposta com recomendação. */
export const ESTIMATE_NOTE = 'É uma estimativa pelo que está lançado no app.'

/** "julho" neste ano; "julho de 2028" fora dele. */
export function planMonth(month: YearMonth, today: LocalDate): string {
  const name = monthName(month)
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} de ${month.slice(0, 4)}`
}

const monthsText = (count: number) => (count === 1 ? '1 mês' : `${String(count)} meses`)

function duration(months: number): string {
  if (months < 24) return monthsText(months)
  const years = Math.floor(months / 12)
  const rest = months % 12
  return rest === 0 ? `${String(years)} anos` : `${String(years)} anos e ${monthsText(rest)}`
}

const listOf = (names: readonly string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names.at(-1) ?? ''}`

export function renderHeadline(plan: PlanEvaluation, ctx: PlanTextContext): string {
  const { title, month } = plan
  switch (plan.verdict) {
    case 'buy_now':
      return `${title}: dá para comprar agora, sem aperto.`
    case 'buy_careful':
      return `${title}: dá para comprar agora, mas um mês ruim aperta.`
    case 'wait':
      return month === null || month === monthOf(ctx.today)
        ? `${title}: espera o fim do mês, e aí cabe sem aperto.`
        : `${title}: espera até ${planMonth(month, ctx.today)}, e aí cabe sem aperto.`
    case 'cheaper':
      return plan.cheaper === null
        ? `${title}: esse preço não cabe.`
        : `${title}: esse preço não cabe, mas até uns ${ctx.money(plan.cheaper.cents)} dá em ${planMonth(plan.cheaper.month, ctx.today)}.`
    case 'not_recommended':
      return `${title}: por enquanto não recomendo.`
    case 'need_data':
      return (
        plan.questions.find((q) => q.required)?.text ?? `${title}: falta um dado para responder.`
      )
  }
}

export function renderReason(reason: Reason, ctx: PlanTextContext): string {
  const { money, today } = ctx
  switch (reason.code) {
    case 'no_price':
      return 'Falta o preço.'
    case 'no_income':
      return 'Não achei receita nos meses fechados.'
    case 'no_spending':
      return 'Ainda não há um mês fechado de gastos.'
    case 'overdue_card':
      return `Tem ${money(reason.cents)} de fatura vencida: ela vem primeiro.`
    case 'card_over_limit':
      return `O cartão passou ${money(reason.cents)} do limite.`
    case 'no_surplus':
      return `Entram ${money(reason.incomeCents)} por mês e saem ${money(reason.spendingCents)}, fora as parcelas: não sobra para guardar.`
    case 'monthly_cost':
      return `Custaria ${money(reason.costCents)} por mês para manter. Hoje sobram ${money(reason.slackCents)}, e é bom ficar com ${money(reason.keepCents)} livres.`
    case 'reserve_gap':
      return reason.haveCents < 0
        ? `Pagando hoje, faltariam ${money(-reason.haveCents)} até o fim do mês, e ainda tem a reserva de ${monthsText(reason.months)}, ${money(reason.needCents)}.`
        : `Pagando hoje, o mês fecharia com ${money(reason.haveCents)} nas contas, e a reserva de ${monthsText(reason.months)} pede ${money(reason.needCents)}.`
    case 'price_outruns_saving':
      return `O preço sobe uns ${money(reason.growthCents)} por mês e sobram ${money(reason.savingCents)}: só esperar não resolve.`
    case 'higher_priority':
      return `${listOf(reason.planIds.map(ctx.planTitle))} vem antes na fila.`
    case 'misses_target':
      return reason.month === null
        ? `Para ${planMonth(reason.target, today)} não dá.`
        : `Para ${planMonth(reason.target, today)} não dá: o dinheiro chega em ${planMonth(reason.month, today)}.`
    case 'too_far':
      return reason.months === null
        ? 'No ritmo de hoje, não chega nem em 10 anos.'
        : `No ritmo de hoje, levaria ${duration(reason.months)}.`
    case 'bad_month_breaks':
      return 'Com a renda do mês fraco e o gasto do mês caro, a reserva não fica inteira.'
    case 'small_purchase':
      return 'É pequena perto da sua renda, então não precisa esperar a reserva.'
    case 'reserve_kept':
      return `Depois de pagar, ainda ficam ${money(reason.leftCents)}, mais que ${monthsText(reason.months)} de gasto.`
    case 'slack_kept':
      return `Com o custo por mês, ainda sobram ${money(reason.slackCents)}.`
    case 'income_shift':
      return `Sua renda mudou de ${money(reason.fromCents)} para ${money(reason.toCents)}, e usei a nova.`
  }
}

export function renderIssue(issue: ConfidenceIssue, ctx: PlanTextContext): string {
  const { money } = ctx
  switch (issue.code) {
    case 'short_history':
      return issue.months === 0
        ? 'ainda não há mês fechado'
        : `só ${monthsText(issue.months)} de histórico`
    case 'irregular_income':
      return 'a renda varia bastante'
    case 'stale_price':
      return `o preço tem ${String(issue.days)} dias`
    case 'estimated_costs':
      return `${money(issue.cents)} por mês são suposição minha`
    case 'stale_data':
      return `faz ${String(issue.days)} dias que nada é lançado`
    case 'saved_exceeds_cash':
      return `o separado passa em ${money(issue.cents)} do que há nas contas`
    case 'user_numbers':
      return 'usei a renda ou o gasto que você informou'
  }
}

const LEVEL = { high: 'alta', medium: 'média', low: 'baixa' } as const

export function renderConfidence(plan: PlanEvaluation, ctx: PlanTextContext): string {
  const { level, issues } = plan.confidence
  const why = issues.map((i) => renderIssue(i, ctx)).join('; ')
  return why === '' ? `Confiança ${LEVEL[level]}.` : `Confiança ${LEVEL[level]}: ${why}.`
}

export function renderLever(lever: Lever, ctx: PlanTextContext): string {
  const { money, today } = ctx
  const when = planMonth(lever.month, today)
  const gain =
    lever.monthsGained === null
      ? `passa a dar em ${when}`
      : lever.monthsGained < 1
        ? 'dá ainda este mês'
        : `adianta ${monthsText(lever.monthsGained)}, para ${when}`
  switch (lever.type) {
    case 'cut_category':
      return `Gastar ${money(lever.cents)} a menos por mês com ${ctx.categoryName(lever.categoryId)} ${gain}.`
    case 'extra_monthly':
      return `Guardar mais ${money(lever.cents)} por mês ${gain}.`
    case 'lump_sum':
      return `Se entrarem ${money(lever.cents)} de uma vez, dá para comprar agora.`
    case 'use_other_plan':
      return `Usar os ${money(lever.cents)} separados para ${ctx.planTitle(lever.planId)} ${gain}.`
  }
}

const MODE = {
  cash: 'À vista',
  card: 'No cartão',
  financing: 'Financiado',
  consortium: 'Consórcio',
} as const

export function renderPayment(option: PaymentOption, ctx: PlanTextContext): string {
  const { money, today } = ctx
  const parts: string[] = []
  if (option.months > 0) {
    if (option.upfrontCents > 0) parts.push(`${money(option.upfrontCents)} na entrada`)
    parts.push(`${String(option.months)}x de ${money(option.monthlyCents)}`)
  } else parts.push(money(option.upfrontCents))
  const extra = option.extraCents > 0 ? `, ${money(option.extraCents)} a mais` : ''
  const when =
    option.month !== null
      ? option.month === monthOf(today)
        ? 'Cabe já.'
        : `Cabe em ${planMonth(option.month, today)}.`
      : option.blockedBy === 'limit'
        ? 'Passa do limite do cartão.'
        : option.blockedBy === 'draw'
          ? 'Sem data certa: depende de sorteio ou lance.'
          : 'Não cabe no orçamento.'
  const basis = option.basis === 'assumption' ? ' Conta com valores médios, não é proposta.' : ''
  return `${MODE[option.mode]}: ${parts.join(' + ')}${extra}. ${when}${basis}`
}

export function renderCost(plan: PlanEvaluation, ctx: PlanTextContext): string {
  const { cost } = plan
  const { money } = ctx
  if (cost === null) return 'Sem o preço, ainda não dá para somar o custo.'
  const lines = [`Para comprar: ${money(cost.upfrontCents)}.`]
  if (cost.monthlyCashCents !== 0) {
    const biggest = [...cost.lines]
      .filter((l) => l.when === 'monthly' && l.cash && l.cents > 0)
      .sort((a, b) => b.cents - a.cents)
      .slice(0, 3)
      .map((l) => `${l.label} ${money(l.cents)}`)
    lines.push(
      cost.monthlyCashCents > 0
        ? `Para manter: ${money(cost.monthlyCashCents)} por mês. O que mais pesa: ${biggest.join(', ')}.`
        : `Para manter: sai ${money(-cost.monthlyCashCents)} por mês mais barato que hoje.`,
      `No primeiro ano: ${money(cost.firstYearCents)}.`,
    )
  }
  if (cost.lines.some((l) => l.basis === 'assumption')) {
    lines.push('Parte disso é suposição minha, e dá para corrigir no plano.')
  }
  if (cost.notIncluded.length > 0) {
    lines.push(
      `Ficou de fora: ${cost.notIncluded.map((n) => n.charAt(0).toLowerCase() + n.slice(1)).join('; ')}.`,
    )
  }
  return lines.join('\n')
}

/** Quanto guardar, a partir de quando. */
export function renderContribution(plan: PlanEvaluation, ctx: PlanTextContext): string | null {
  const { contribution } = plan
  const { money, today } = ctx
  if (contribution === null) return null
  const { setAsideNowCents, suggestedCents, toReserveCents, startsIn, chosenCents, chosenReaches } =
    contribution
  if (chosenCents !== null) {
    return chosenReaches === null
      ? `Guardando ${money(chosenCents)} por mês, não chega.`
      : `Guardando ${money(chosenCents)} por mês, completa em ${planMonth(chosenReaches, today)}.`
  }
  if (plan.verdict !== 'wait' || suggestedCents === null) return null
  const now = setAsideNowCents > 0 ? `Dá para separar ${money(setAsideNowCents)} hoje` : ''
  if (suggestedCents === 0) return now === '' ? null : `${now}.`
  const start = startsIn > monthOf(today) ? ` a partir de ${planMonth(startsIn, today)}` : ''
  const reserve =
    toReserveCents > 0 ? ` para o plano, e mais ${money(toReserveCents)} para reserva` : ''
  return now === ''
    ? `Guarda ${money(suggestedCents)} por mês${start}${reserve}.`
    : `${now} e guardar ${money(suggestedCents)} por mês${start}${reserve}.`
}

/** Só o motivo que mais pesa, o que fazer e o quanto confiar: cabe numa mensagem. */
export function renderPlan(plan: PlanEvaluation, ctx: PlanTextContext): string {
  const lines = [renderHeadline(plan, ctx)]
  if (plan.verdict === 'need_data') {
    const { comfortable } = plan
    if (comfortable !== null) {
      lines.push(
        `Enquanto isso: sem aperto, hoje cabe até ${ctx.money(comfortable.nowCents)}, e em 12 meses até ${ctx.money(comfortable.in12MonthsCents)}.`,
        ESTIMATE_NOTE,
      )
    }
    return lines.join('\n')
  }
  lines.push(...plan.reasons.slice(0, 2).map((r) => renderReason(r, ctx)))
  const contribution = renderContribution(plan, ctx)
  if (contribution !== null) lines.push(contribution)
  const [lever] = plan.levers
  if (lever !== undefined && plan.verdict !== 'buy_careful') lines.push(renderLever(lever, ctx))
  const { tight } = plan.scenarios
  if (plan.verdict === 'wait' && tight.month !== null && tight.month !== plan.month) {
    lines.push(
      tight.today
        ? 'Com aperto, já dá.'
        : `Com aperto, daria em ${planMonth(tight.month, ctx.today)}.`,
    )
  }
  lines.push(`${renderConfidence(plan, ctx)} ${ESTIMATE_NOTE}`)
  return lines.join('\n')
}

export function renderPlanList(result: PlansEvaluation, ctx: PlanTextContext): string {
  if (result.plans.length === 0) {
    return 'Nenhum plano ainda. Manda o que você quer, tipo: quero um notebook de 4 mil'
  }
  return result.plans
    .map((plan, i) => {
      const progress = plan.progress === null ? '' : ` (${String(plan.progress.percent)}% guardado)`
      return `${String(i + 1)}. ${renderHeadline(plan, ctx)}${progress}`
    })
    .join('\n')
}

export function renderProgress(plan: PlanEvaluation, ctx: PlanTextContext): string {
  const { progress } = plan
  if (progress === null) return renderHeadline(plan, ctx)
  const today = plan.payments.find((p) => p.mode === 'cash')?.upfrontCents ?? progress.neededCents
  const rises = progress.neededCents > today
  const missing = Math.max(sumCents([progress.neededCents, -progress.savedCents]), 0)
  return `${plan.title}: ${ctx.money(progress.savedCents)} de ${ctx.money(progress.neededCents)}, ${String(progress.percent)}%. ${missing === 0 ? 'Completou.' : `Faltam ${ctx.money(missing)}${rises ? ', já com a alta do preço até lá' : ''}.`}`
}

/** "O dinheiro parado renderia…": informação, não conselho de investimento. */
export function renderOpportunity(
  plan: PlanEvaluation,
  yearlyRateBp: number,
  ctx: PlanTextContext,
): string | null {
  if (plan.opportunityYearCents === null || plan.opportunityYearCents <= 0) return null
  return `A ${percentFromBp(yearlyRateBp)} ao ano, a taxa dos seus ajustes, esse dinheiro renderia uns ${ctx.money(plan.opportunityYearCents)} em 12 meses.`
}
