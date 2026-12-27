/**
 * O que o app pergunta (ADR 0042): só o que muda a resposta. No máximo uma
 * pergunta obrigatória de cada vez; o resto o app supõe, mostra como suposição
 * e deixa corrigir.
 */
import type { PlanInput, PlanKind, PlanQuestion } from './types.ts'

/**
 * A Fipe só oferece consulta no site e no aplicativo dela, sem API nem arquivo
 * (site oficial, consultado em 24/12/2026). O app abre a página, e a pessoa
 * traz o preço.
 */
export const FIPE_URL = 'https://veiculos.fipe.org.br/'

const PRICE_TEXT: Record<PlanKind, string> = {
  car: 'Quanto custa o carro que você tem em mente?',
  motorcycle: 'Quanto custa a moto que você tem em mente?',
  trip: 'Quanto deve custar a viagem inteira, somando tudo que você vai pagar?',
  electronics: 'Quanto está custando?',
  home_item: 'Quanto está custando, já com a entrega?',
  course: 'Quanto custa o curso inteiro?',
  property: 'Quanto você precisa juntar para a entrada?',
  generic: 'Quanto custa?',
}

const isVehicle = (kind: PlanKind) => kind === 'car' || kind === 'motorcycle'

export const WHAT_QUESTION: PlanQuestion = {
  id: 'what',
  text: 'O que você quer comprar ou fazer?',
  answer: 'text',
  required: true,
  help: null,
}

export type AskablePlan = Pick<
  PlanInput,
  'kind' | 'price' | 'targetMonth' | 'tradeInCents' | 'details'
> & {
  /** "Trocar de celular": existe um antigo que pode ser vendido. */
  replaces?: boolean
}

export function priceQuestion(kind: PlanKind): PlanQuestion {
  return {
    id: 'price',
    text: PRICE_TEXT[kind],
    answer: 'money',
    required: true,
    help: isVehicle(kind) ? { label: 'Ver o preço no site da Fipe', url: FIPE_URL } : null,
  }
}

export function planQuestions(
  plan: AskablePlan,
  missing: { income: boolean; spending: boolean } = { income: false, spending: false },
): PlanQuestion[] {
  const questions: PlanQuestion[] = []
  const ask = (
    id: PlanQuestion['id'],
    text: string,
    answer: PlanQuestion['answer'],
    required = false,
  ) => questions.push({ id, text, answer, required, help: null })

  if (plan.price === null) questions.push(priceQuestion(plan.kind))
  if (missing.income) ask('income', 'Quanto costuma entrar por mês?', 'money', true)
  if (missing.spending) ask('spending', 'Quanto você costuma gastar por mês?', 'money', true)
  if (plan.kind === 'trip' && plan.targetMonth === null) {
    ask('when', 'Em que mês você quer viajar?', 'month')
  }
  if (plan.replaces === true && plan.tradeInCents === 0) {
    ask('trade_in', 'Vai vender o antigo? Por quanto, mais ou menos?', 'money')
  }
  if (isVehicle(plan.kind)) {
    const costs = plan.details.costs ?? {}
    if (costs.insurance === undefined) {
      ask('insurance', 'Já cotou o seguro? Quanto fica por mês?', 'money')
    }
    if (costs.fuel === undefined && plan.details.kmPerMonth === undefined) {
      ask('km', 'Quantos quilômetros você deve rodar por mês?', 'number')
    }
    if (costs.replaced === undefined) {
      ask('replaced', 'Quanto você gasta hoje com transporte que deixaria de gastar?', 'money')
    }
  }
  return questions
}
