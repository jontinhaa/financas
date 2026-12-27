/**
 * O Financin e os planos (ADR 0042): lê uma pergunta sobre um plano e responde
 * com os números da avaliação. Vale a regra da lupa e do Financin: a pergunta
 * vira uma consulta fechada, o core calcula, e o texto sai de texts.ts.
 */
import { normalizeText } from '../../import/normalize.ts'
import type { Cents } from '../../money.ts'
import { evaluatePlans } from './evaluate.ts'
import { moneyFromText, planKindOf } from './phrase.ts'
import {
  ESTIMATE_NOTE,
  renderConfidence,
  renderContribution,
  renderCost,
  renderHeadline,
  renderLever,
  renderPayment,
  renderPlan,
  renderPlanList,
  renderProgress,
  renderReason,
  type PlanTextContext,
} from './texts.ts'
import type { PlanEvaluation, PlanInput, PlansInput } from './types.ts'

export const PLAN_INTENTS = [
  'list',
  'status',
  'when',
  'why',
  'cost',
  'progress',
  'monthly',
  'faster',
  'payment',
  'how_much',
  'what_if_price',
  'what_if_monthly',
] as const
export type PlanIntent = (typeof PLAN_INTENTS)[number]

export interface PlanQuery {
  intent: PlanIntent
  /** null só em `list`. */
  planId: string | null
  /** Só nos "e se": o preço ou o valor por mês. */
  cents: Cents | null
}

export type PlanQuestionMatch =
  | { kind: 'query'; query: PlanQuery }
  /** Mais de um plano serve: quem chama mostra os nomes para tocar. */
  | { kind: 'which'; intent: PlanIntent; cents: Cents | null; planIds: string[] }

type NamedPlan = Pick<PlanInput, 'id' | 'title' | 'kind'>

/** Na ordem: a primeira que casa vence. */
const INTENT_PATTERNS: readonly [PlanIntent, RegExp][] = [
  ['list', /\b(?:meus planos|quais planos|lista de planos|planos de compra)\b/],
  [
    'what_if_price',
    /\bse\b.*\b(?:custar|custasse|sair|saisse|baixar|baixasse|subir|preco|valer)\b/,
  ],
  ['what_if_monthly', /\bse\b.*\b(?:guardar|guardasse|juntar|juntasse|separar|separasse)\b/],
  [
    'progress',
    /\b(?:ja (?:guardei|juntei|tenho)|(?:guardei|juntei) quanto|quanto (?:ja )?(?:guardei|juntei)|quanto falta)\b/,
  ],
  ['monthly', /\bquanto\b.*\b(?:guardar|juntar|separar|economizar|por mes pra)\b/],
  ['faster', /\b(?:adiant\w*|antecip\w*|aceler\w*|mais rapido|mais cedo|antes)\b/],
  ['how_much', /\b(?:ate quanto|quanto (?:eu )?posso (?:pagar|gastar)|mais barato|qual valor)\b/],
  [
    'payment',
    /\b(?:financiar|financiado|financiamento|consorcio|parcelar|parcelado|parcelas|a vista|no cartao)\b/,
  ],
  ['cost', /\b(?:quanto (?:custa|sai|fica)|custo|custos|manter|gasto por mes)\b/],
  ['why', /\b(?:por que|porque|pq|motivo)\b/],
  ['when', /\b(?:quando|que mes|quanto tempo|data)\b/],
  [
    'status',
    /\b(?:da pra comprar|vale a pena|devo|posso comprar|recomenda|como (?:ta|esta|vai|anda)|plano)\b/,
  ],
]

const COMMON_WORDS = new Set([
  'viagem',
  'plano',
  'comprar',
  'novo',
  'nova',
  'usado',
  'usada',
  'para',
  'pro',
  'pra',
  'com',
  'uma',
  'dos',
  'das',
  'por',
])

function plansNamedIn(norm: string, plans: readonly NamedPlan[]): NamedPlan[] {
  const words = new Set(norm.split(' '))
  const scored = plans.map((plan) => {
    const title = normalizeText(plan.title)
    const own = title.split(' ').filter((w) => w.length >= 2 && !COMMON_WORDS.has(w))
    const hits = own.filter((w) => words.has(w)).length
    return { plan, score: ` ${norm} `.includes(` ${title} `) ? 100 : hits }
  })
  const best = Math.max(0, ...scored.map((s) => s.score))
  if (best > 0) return scored.filter((s) => s.score === best).map((s) => s.plan)
  // "o carro" para o plano "Onix 2020": vale o tipo.
  const kind = planKindOf(norm)
  return kind === 'generic' ? [] : plans.filter((p) => p.kind === kind)
}

/**
 * Lê uma pergunta sobre planos. null = não é sobre um plano. `current` é o
 * plano aberto na tela ou o último da conversa: serve de assunto quando a
 * pergunta não cita nenhum ("e se eu guardar 500?").
 */
export function parsePlanQuestion(
  text: string,
  plans: readonly NamedPlan[],
  current: string | null = null,
): PlanQuestionMatch | null {
  const norm = normalizeText(text)
  if (norm === '' || plans.length === 0) return null
  const intent = INTENT_PATTERNS.find(([, pattern]) => pattern.test(norm))?.[0]
  if (intent === undefined) return null
  if (intent === 'list') return { kind: 'query', query: { intent, planId: null, cents: null } }

  let cents: Cents | null = null
  if (intent === 'what_if_price' || intent === 'what_if_monthly') {
    cents = moneyFromText(text)
    if (cents === null) return null
  }
  const named = plansNamedIn(norm, plans)
  const [only] = named
  if (named.length === 1 && only !== undefined) {
    return { kind: 'query', query: { intent, planId: only.id, cents } }
  }
  if (named.length > 1) return { kind: 'which', intent, cents, planIds: named.map((p) => p.id) }
  const open = plans.find((p) => p.id === current)
  if (open !== undefined) return { kind: 'query', query: { intent, planId: open.id, cents } }
  // "plano" sem dizer qual: com um só, é ele.
  if (!/\bplanos?\b/.test(norm)) return null
  const [first] = plans
  return plans.length === 1 && first !== undefined
    ? { kind: 'query', query: { intent, planId: first.id, cents } }
    : { kind: 'which', intent, cents, planIds: plans.map((p) => p.id) }
}

export interface PlanAnswer {
  text: string
  /** O plano da resposta, para o link e para a próxima pergunta. */
  planId: string | null
  /** O que a tela pode desenhar junto; null na lista. */
  evaluation: PlanEvaluation | null
}

function withQuery(input: PlansInput, query: PlanQuery): PlansInput {
  if (query.cents === null || query.cents <= 0) return input
  const cents = query.cents
  return {
    ...input,
    plans: input.plans.map((plan) => {
      if (plan.id !== query.planId) return plan
      return query.intent === 'what_if_price'
        ? { ...plan, price: { cents, source: 'typed', asOf: input.insights.today } }
        : { ...plan, chosenMonthlyCents: cents }
    }),
  }
}

/** Responde pelo core. null = o plano não existe mais. */
export function answerPlanQuestion(
  query: PlanQuery,
  input: PlansInput,
  ctx: PlanTextContext,
): PlanAnswer | null {
  const result = evaluatePlans(withQuery(input, query))
  if (query.intent === 'list') {
    return { text: renderPlanList(result, ctx), planId: null, evaluation: null }
  }
  const plan = result.plans.find((p) => p.planId === query.planId)
  if (plan === undefined) return null
  const say = (...lines: (string | null)[]): PlanAnswer => ({
    text: lines.filter((l) => l !== null && l !== '').join('\n'),
    planId: plan.planId,
    evaluation: plan,
  })
  // Sem preço ou sem renda, toda pergunta cai na mesma: o que falta.
  if (plan.verdict === 'need_data') return say(renderPlan(plan, ctx))
  switch (query.intent) {
    case 'status':
      return say(renderPlan(plan, ctx))
    case 'when':
      return say(
        renderHeadline(plan, ctx),
        plan.reasons[0] === undefined ? null : renderReason(plan.reasons[0], ctx),
        ESTIMATE_NOTE,
      )
    case 'why':
      return say(
        renderHeadline(plan, ctx),
        ...plan.reasons.map((r) => renderReason(r, ctx)),
        renderConfidence(plan, ctx),
      )
    case 'cost':
      return say(renderCost(plan, ctx))
    case 'progress':
      return say(renderProgress(plan, ctx), renderContribution(plan, ctx))
    case 'monthly':
      return say(renderContribution(plan, ctx) ?? renderHeadline(plan, ctx), ESTIMATE_NOTE)
    case 'faster':
      return plan.levers.length === 0
        ? say(renderHeadline(plan, ctx), 'Não achei um corte que adiante a data sozinho.')
        : say(...plan.levers.map((l) => renderLever(l, ctx)), ESTIMATE_NOTE)
    case 'payment':
      return say(...plan.payments.map((p) => renderPayment(p, ctx)), ESTIMATE_NOTE)
    case 'how_much': {
      const { comfortable } = plan
      return comfortable === null
        ? say(renderHeadline(plan, ctx))
        : say(
            `${plan.title}: sem aperto, hoje cabe até ${ctx.money(comfortable.nowCents)}. Em 12 meses, até ${ctx.money(comfortable.in12MonthsCents)}; em 24, até ${ctx.money(comfortable.in24MonthsCents)}.`,
            ESTIMATE_NOTE,
          )
    }
    case 'what_if_price':
      return say(`Por ${ctx.money(query.cents ?? 0)}:`, renderPlan(plan, ctx))
    case 'what_if_monthly':
      return say(renderContribution(plan, ctx), ESTIMATE_NOTE)
  }
}
