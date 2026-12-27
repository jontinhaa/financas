/**
 * Do rascunho ao plano, uma resposta por vez (ADR 0042 e 0046). A pessoa
 * responde do jeito dela ("uns 40 mil", "julho", "não"); aqui vira dado, ou
 * null quando não deu para entender e vale perguntar de novo.
 */
import { normalizeText } from '../../import/normalize.ts'
import type { LocalDate } from '../../time.ts'
import { WISH_TITLE_MAX_LENGTH } from '../phrase.ts'
import {
  moneyFromText,
  monthFromText,
  parsePlanPhrase,
  planKindOf,
  type PlanDraft,
} from './phrase.ts'
import type { CostLineId, PlanInput, PlanQuestionId } from './types.ts'

export function planFromDraft(
  draft: PlanDraft,
  { id, priority, today }: { id: string; priority: number; today: LocalDate },
): PlanInput {
  return {
    id,
    title: draft.title,
    kind: draft.kind,
    priority,
    price:
      draft.priceCents === null ? null : { cents: draft.priceCents, source: 'typed', asOf: today },
    targetMonth: draft.targetMonth,
    targetIsFirm: false,
    tradeInCents: 0,
    savedElsewhereCents: 0,
    depositedCents: 0,
    chosenMonthlyCents: null,
    details: draft.details,
    offers: [],
  }
}

/** "não", "nada", "não gasto": zero dito com palavra. */
const NOTHING = /^(?:nao|nada|nenhum|nenhuma|zero|0)\b/
const MAX_KM = 30_000

const withCost = (plan: PlanInput, line: CostLineId, cents: number): PlanInput => ({
  ...plan,
  details: { ...plan.details, costs: { ...plan.details.costs, [line]: cents } },
})

/**
 * Aplica a resposta de uma pergunta do plano. Renda e gasto valem para todos os
 * planos e ficam nos ajustes: quem chama cuida deles.
 */
export function answerPlan(
  plan: PlanInput,
  question: Exclude<PlanQuestionId, 'income' | 'spending'>,
  text: string,
  today: LocalDate,
): PlanInput | null {
  const norm = normalizeText(text)
  if (norm === '') return null
  const money = NOTHING.test(norm) ? 0 : moneyFromText(text)
  switch (question) {
    case 'what': {
      const read = parsePlanPhrase(text, today) ?? parsePlanPhrase(`quero ${text}`, today)
      if (read !== null && read.title !== '') {
        return {
          ...plan,
          title: read.title,
          kind: read.kind,
          details: { ...plan.details, ...read.details },
          price:
            plan.price ??
            (read.priceCents === null
              ? null
              : { cents: read.priceCents, source: 'typed', asOf: today }),
          targetMonth: plan.targetMonth ?? read.targetMonth,
        }
      }
      const title = text.trim().slice(0, WISH_TITLE_MAX_LENGTH)
      return {
        ...plan,
        title: title.charAt(0).toUpperCase() + title.slice(1),
        kind: planKindOf(title),
      }
    }
    case 'price':
      return money === null || money === 0
        ? null
        : { ...plan, price: { cents: money, source: 'typed', asOf: today } }
    case 'when': {
      const month = monthFromText(text, today)
      return month === null ? null : { ...plan, targetMonth: month }
    }
    case 'trade_in':
      return money === null ? null : { ...plan, tradeInCents: money }
    case 'insurance':
    case 'replaced':
      return money === null ? null : withCost(plan, question, money)
    case 'km': {
      const digits = /\d[\d.]*/.exec(text)?.[0].replaceAll('.', '')
      const km = digits === undefined ? null : Number(digits) * (/\bmil\b/.test(norm) ? 1000 : 1)
      return km === null || km > MAX_KM
        ? null
        : { ...plan, details: { ...plan.details, kmPerMonth: km } }
    }
  }
}
