/**
 * O Financin puxando assunto (ADR 0023): um destaque do mês quando o chat
 * abre e até três próximas perguntas depois de cada resposta. Tudo calculado
 * aqui, com os números do painel (ADR 0016); a IA não participa.
 *
 * Mesma voz dos vigias (ADR 0009): curto, com o número e o próximo passo,
 * sem bronca e com no máximo um emoji.
 */
import { lastDayOf } from '../card/cycle.ts'
import type { BudgetProgress } from '../dashboard/budget.ts'
import type { MonthForecast } from '../dashboard/forecast.ts'
import type { PacePoint } from '../dashboard/pace.ts'
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import type { Cents } from '../money.ts'
import { monthName } from '../monitors/catalog.ts'
import type { LocalDate } from '../time.ts'
import type { Answer, AnswerOption } from './answer.ts'
import type { AnswerTextContext } from './answerTexts.ts'
import type { Question, QuestionIntent } from './question.ts'

/** Quantos botões de próxima pergunta, no máximo. */
export const FOLLOW_UP_LIMIT = 3

/** Ritmo só vira destaque com diferença de pelo menos 10% e R$ 50. */
export const PACE_MIN_PERCENT = 10
export const PACE_MIN_DIFF_CENTS = 5000

const ask = (
  intent: QuestionIntent,
  month: YearMonth,
  extra: Partial<Pick<Question, 'categoryHint' | 'subject' | 'span'>> = {},
): Question => ({ intent, month, categoryHint: null, ...extra })

const option = (label: string, question: Question): AnswerOption => ({ label, question })

/** A mesma pergunta com outra intenção, mantendo o assunto. */
const sameSubject = (question: Question, intent: QuestionIntent): Question => ({
  ...question,
  intent,
})

/**
 * Até três próximas perguntas, já prontas, para depois de uma resposta.
 * Pergunta de volta e "não achei" não ganham: lá os botões são as opções.
 */
export function followUpsFor(
  question: Question,
  answer: Answer,
  ctx: Pick<AnswerTextContext, 'today' | 'categoryName'>,
): AnswerOption[] {
  const current = monthOf(ctx.today)
  const isCurrent = question.month === current
  const previousName = monthName(shiftMonth(question.month, -1))
  // Período solto ('hoje', 'semana passada') não tem mês anterior para comparar.
  const span = question.span === undefined ? {} : { span: question.span }
  const comparable = question.span === undefined
  const compare = option(
    `Comparar com ${previousName}`,
    sameSubject(question, 'compare_last_month'),
  )
  const top = option('Onde mais gastei?', ask('top_categories', question.month, span))
  const forecast = option('Previsão do mês', ask('forecast', current))
  const canSpend = option('Quanto ainda posso gastar?', ask('safe_to_spend', current))

  const list: AnswerOption[] = []
  switch (answer.kind) {
    case 'spent_category':
      list.push(
        option('Ver os lançamentos', sameSubject(question, 'list_transactions')),
        ...(comparable ? [compare] : []),
        option('Como está o teto?', sameSubject(question, 'budget_status')),
      )
      break
    case 'spent_subject':
      list.push(option('Ver os lançamentos', sameSubject(question, 'list_transactions')))
      if (comparable) list.push(compare)
      break
    case 'spent_total':
      list.push(top, option('Maiores gastos', ask('biggest_expenses', question.month, span)))
      if (isCurrent) list.push(forecast)
      break
    case 'top_categories': {
      const first = answer.items[0]
      if (first !== undefined) {
        list.push(
          option(
            `Ver ${ctx.categoryName(first.categoryId)}`,
            ask('list_transactions', question.month, {
              categoryHint: ctx.categoryName(first.categoryId),
              subject: { kind: 'category', id: first.categoryId },
              ...span,
            }),
          ),
        )
      }
      if (comparable)
        list.push(option(`Comparar com ${previousName}`, ask('compare_last_month', question.month)))
      if (isCurrent) list.push(forecast)
      break
    }
    case 'budget_status':
      if (isCurrent) list.push(canSpend, forecast)
      break
    case 'forecast':
      list.push(canSpend, top)
      break
    case 'safe_to_spend':
      list.push(
        answer.basis === 'budget'
          ? forecast
          : option('Como estão os tetos?', ask('budget_status', current)),
        top,
      )
      break
    case 'free_money':
      list.push(option('O que vem aí?', ask('upcoming', current)), forecast)
      break
    case 'upcoming':
      list.push(canSpend, forecast)
      break
    case 'transactions':
      if (answer.mode === 'biggest') list.push(top)
      else if (answer.label !== null && comparable) list.push(compare)
      break
    case 'compare_last_month':
      list.push(top)
      break
    case 'income_total':
      list.push(option('Quanto gastei?', ask('spent_total', question.month, span)))
      break
    case 'balance':
      list.push(forecast)
      break
    case 'clarify':
    case 'category_not_found':
    case 'no_budget_for_subject':
    case 'future_month':
    case 'forecast_not_current':
    case 'needs_app':
      break
  }
  return list.slice(0, FOLLOW_UP_LIMIT)
}

/** Os números do painel do mês atual que a abertura olha. */
export interface OpeningInput {
  today: LocalDate
  /** Gasto do mês até agora. */
  spentCents: Cents
  /** Tetos do mês, do mais apertado para o mais folgado (budgetProgress). */
  budgets: readonly BudgetProgress[]
  pace: readonly PacePoint[]
  forecast: MonthForecast | null
  /** Gasto por categoria, do maior para o menor (categoryComparison). */
  categories: readonly { categoryId: string | null; currentCents: Cents }[]
}

export type Opening =
  | { kind: 'budget'; item: BudgetProgress; daysLeft: number }
  | { kind: 'pace'; currentCents: Cents; averageCents: Cents; percent: number }
  | { kind: 'forecast'; forecastCents: Cents }
  | { kind: 'top'; categoryId: string; categoryCents: Cents; spentCents: Cents }

/**
 * O destaque do mês para abrir a conversa, por ordem de importância: teto
 * passado ou quase, ritmo acima do normal, previsão negativa, ritmo abaixo
 * do normal e, por fim, onde mais foi dinheiro. null = mês sem gasto ainda.
 */
export function pickOpening(input: OpeningInput): Opening | null {
  // Sem gasto ainda, nada a destacar: elogiar R$ 0,00 no dia 2 não diz nada.
  if (input.spentCents <= 0) return null
  const month = monthOf(input.today)
  const day = Number(input.today.slice(8, 10))
  const daysLeft = lastDayOf(month) - day + 1

  const tight = input.budgets.find((b) => b.level === 'over' || b.level === 'warning')
  if (tight !== undefined) return { kind: 'budget', item: tight, daysLeft }

  const point = input.pace[day - 1]
  const pace =
    point?.currentCents !== null &&
    point?.currentCents !== undefined &&
    point.averageCents !== null &&
    point.averageCents > 0
      ? {
          kind: 'pace' as const,
          currentCents: point.currentCents,
          averageCents: point.averageCents,
          percent: Math.round(
            ((point.currentCents - point.averageCents) * 100) / point.averageCents,
          ),
        }
      : null
  const paceMatters =
    pace !== null &&
    Math.abs(pace.percent) >= PACE_MIN_PERCENT &&
    Math.abs(pace.currentCents - pace.averageCents) >= PACE_MIN_DIFF_CENTS
  if (pace !== null && paceMatters && pace.percent > 0) return pace

  if (input.forecast !== null && input.forecast.forecastCents < 0)
    return { kind: 'forecast', forecastCents: input.forecast.forecastCents }

  if (pace !== null && paceMatters) return pace

  const first = input.categories.find((c) => c.categoryId !== null && c.currentCents > 0)
  if (first === undefined || first.categoryId === null) return null
  return {
    kind: 'top',
    categoryId: first.categoryId,
    categoryCents: first.currentCents,
    spentCents: input.spentCents,
  }
}

/** O texto e os botões do destaque. */
export function openingMessage(
  opening: Opening,
  ctx: AnswerTextContext,
): { text: string; actions: AnswerOption[] } {
  const { money } = ctx
  const month = monthOf(ctx.today)
  const days = (n: number) => `${String(n)} ${n === 1 ? 'dia' : 'dias'}`
  const see = (categoryId: string) =>
    option(
      `Ver ${ctx.categoryName(categoryId)}`,
      ask('list_transactions', month, {
        categoryHint: ctx.categoryName(categoryId),
        subject: { kind: 'category', id: categoryId },
      }),
    )
  const top = option('Onde mais gastei?', ask('top_categories', month))
  const forecast = option('Previsão do mês', ask('forecast', month))

  switch (opening.kind) {
    case 'budget': {
      const { item } = opening
      const name = ctx.categoryName(item.categoryId)
      const text =
        item.leftCents < 0
          ? `Oi! ${name} já passou ${money(-item.leftCents)} do teto este mês. Quer ver para onde foi?`
          : `Oi! Faltam ${days(opening.daysLeft)} e ${name} já está em ${String(item.percent)}% do teto: sobram ${money(item.leftCents)}.`
      return {
        text,
        actions: [
          see(item.categoryId),
          option('Como estão os tetos?', ask('budget_status', month)),
        ],
      }
    }
    case 'pace': {
      const above = opening.percent > 0
      const text = above
        ? `Oi! Até hoje foram ${money(opening.currentCents)}, ${String(opening.percent)}% acima do normal para este ponto do mês.`
        : `Oi! Até hoje foram ${money(opening.currentCents)}, ${String(-opening.percent)}% abaixo do normal para este ponto do mês. Mandou bem.`
      return { text, actions: above ? [top, forecast] : [forecast, top] }
    }
    case 'forecast':
      return {
        text: `Oi! Pela previsão, o mês fecha em ${money(opening.forecastCents)} nas contas. Quer ver onde dá para segurar?`,
        actions: [top, option('Quanto ainda posso gastar?', ask('safe_to_spend', month))],
      }
    case 'top':
      return {
        text: `Oi! Em ${monthName(month)}, até agora, foram ${money(opening.spentCents)} de gastos. A maior parte em ${ctx.categoryName(opening.categoryId)}: ${money(opening.categoryCents)}.`,
        actions: [see(opening.categoryId), forecast],
      }
  }
}
