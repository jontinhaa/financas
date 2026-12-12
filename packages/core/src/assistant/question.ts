/**
 * Perguntas estruturadas (ADR 0009 e 0019). Uma pergunta vira uma consulta:
 * intenção + período + como a pessoa chamou a categoria. Quem calcula é o
 * core (answer.ts), nunca a IA.
 *
 * `parseQuestion` entende os jeitos comuns de perguntar, sem IA. Quando não
 * entende, a IA recebe só o texto e devolve o mesmo formato (aiTasks.ts).
 */
import { z } from 'zod'

import { normalizeText } from '../import/normalize.ts'
import { isYearMonth, monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import type { LocalDate } from '../time.ts'

export const QUESTION_INTENTS = [
  'spent_category',
  'spent_total',
  'income_total',
  'balance',
  'budget_status',
  'compare_last_month',
  'top_categories',
] as const
export type QuestionIntent = (typeof QUESTION_INTENTS)[number]

export const QUESTION_PERIODS = ['this_month', 'last_month', 'month'] as const

/** Como a pessoa chamou a categoria ("mercado"). Até 40, o tamanho do nome. */
const HINT_MAX_LENGTH = 40

export interface Question {
  intent: QuestionIntent
  month: YearMonth
  /** Como a pessoa chamou a categoria; null = não citou. */
  categoryHint: string | null
}

/**
 * O formato que a IA devolve. Plano e com todos os campos obrigatórios, para
 * caber no modo `strict` dos provedores (campo opcional = null).
 */
/** Teto de cada texto que volta da IA: o mesmo da frase, que é de onde ele sai. */
export const AI_TEXT_MAX_LENGTH = 300

export const aiQuestionSchema = z.strictObject({
  intent: z.enum([...QUESTION_INTENTS, 'unknown']),
  period: z.enum(QUESTION_PERIODS),
  month: z.string().refine(isYearMonth, 'mês inválido').nullable(),
  // Teto largo: o JSON Schema não manda limite ao provedor, e uma dica longa
  // demais é cortada abaixo em vez de derrubar a resposta inteira.
  categoryHint: z.string().trim().min(1).max(AI_TEXT_MAX_LENGTH).nullable(),
})
export type AiQuestion = z.infer<typeof aiQuestionSchema>

/** Traduz a saída da IA na consulta. null = a IA também não entendeu. */
export function questionFromAi(ai: AiQuestion, today: LocalDate): Question | null {
  if (ai.intent === 'unknown') return null
  const current = monthOf(today)
  let month: YearMonth
  if (ai.period === 'this_month') month = current
  else if (ai.period === 'last_month') month = shiftMonth(current, -1)
  else if (ai.month === null) return null
  else month = ai.month
  const hint = ai.categoryHint?.slice(0, HINT_MAX_LENGTH).trim() ?? null
  return { intent: ai.intent, month, categoryHint: hint === '' ? null : hint }
}

const MONTHS = [
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

/** Palavras que nunca são parte do nome da categoria. */
const STOP_WORDS = new Set([
  ...MONTHS,
  'esse',
  'este',
  'neste',
  'nesse',
  'mes',
  'passado',
  'ultimo',
  'atual',
  'ate',
  'agora',
  'hoje',
  'ano',
  'o',
  'a',
  'os',
  'as',
  'eu',
  'e',
  'que',
  'meu',
  'minha',
  'meus',
  'minhas',
  'ja',
  'por',
  'enquanto',
  'ao',
  'aos',
  'relacao',
  'contra',
  'vs',
  'versus',
])

/** Palavras que vêm antes do nome da categoria ("com mercado", "no delivery"). */
const CONNECTORS = new Set(['com', 'em', 'no', 'na', 'nos', 'nas', 'de', 'do', 'da', 'pra', 'para'])

const SPEND_WORDS = ['gastei', 'gasto', 'gastos', 'gastou', 'paguei', 'gastamos', 'despesa']
const INCOME_WORDS = ['recebi', 'ganhei', 'receita', 'receitas', 'entrou', 'entrada', 'renda']

/**
 * O mês que a pessoa citou: "mês passado", "em março", "março de 2026".
 * `undefined` = não citou mês; null = citou um mês que não existe.
 */
function mentionedMonth(words: readonly string[], today: LocalDate): YearMonth | null | undefined {
  const current = monthOf(today)
  const text = ` ${words.join(' ')} `
  if (/ (mes passado|ultimo mes) /.test(text)) return shiftMonth(current, -1)
  for (let i = 0; i < words.length; i++) {
    const index = MONTHS.indexOf(words[i] ?? '')
    if (index === -1) continue
    const mm = String(index + 1).padStart(2, '0')
    const yearWord = words[i + 1] === 'de' ? words[i + 2] : words[i + 1]
    if (yearWord !== undefined && /^\d{4}$/.test(yearWord)) {
      const month = `${yearWord}-${mm}`
      return isYearMonth(month) ? month : null
    }
    // Sem ano: o mais recente que não está no futuro.
    const thisYear = `${current.slice(0, 4)}-${mm}`
    return thisYear <= current ? thisYear : shiftMonth(thisYear, -12)
  }
  if (/ (esse|este|neste|nesse) mes | mes atual /.test(text)) return current
  return undefined
}

/** O mês citado; sem nada, o atual. null = mês que não existe. */
function monthFrom(words: readonly string[], today: LocalDate): YearMonth | null {
  const month = mentionedMonth(words, today)
  return month === undefined ? monthOf(today) : month
}

/** O que vem depois de "com", "no", "de" até uma palavra de período. */
function categoryFrom(words: readonly string[], after: number): string | null {
  for (let i = after; i < words.length; i++) {
    if (!CONNECTORS.has(words[i] ?? '')) continue
    const picked: string[] = []
    for (let j = i + 1; j < words.length; j++) {
      const word = words[j] ?? ''
      if (
        STOP_WORDS.has(word) ||
        CONNECTORS.has(word) ||
        word.startsWith('compar') ||
        /^\d+$/.test(word)
      ) {
        if (picked.length === 0 && (word === 'o' || word === 'a' || word === 'os' || word === 'as'))
          continue
        break
      }
      picked.push(word)
    }
    if (picked.length > 0) return picked.join(' ').slice(0, HINT_MAX_LENGTH)
  }
  return null
}

const indexOfAny = (words: readonly string[], list: readonly string[]) =>
  words.findIndex((w) => list.includes(w))

const wordsOf = (text: string) =>
  normalizeText(text)
    .split(' ')
    .filter((w) => w !== '')

/** "onde mais gastei", "maiores gastos", "em que gastei mais". */
const TOP_WORDS = ['onde', 'mais', 'maior', 'maiores']

/** Entende as perguntas comuns, sem IA. null = não entendeu. */
export function parseQuestion(text: string, today: LocalDate): Question | null {
  const words = wordsOf(text)
  if (words.length === 0) return null
  const month = monthFrom(words, today)
  if (month === null) return null

  if (words.includes('saldo')) return { intent: 'balance', month, categoryHint: null }

  if (words.includes('orcamento') || words.includes('teto') || words.includes('tetos')) {
    const at = indexOfAny(words, ['orcamento', 'teto', 'tetos'])
    return { intent: 'budget_status', month, categoryHint: categoryFrom(words, at + 1) }
  }

  const spendAt = indexOfAny(words, SPEND_WORDS)
  const compares =
    words.some((w) => w.startsWith('compar')) || ` ${words.join(' ')} `.includes(' em relacao ')
  if (compares) {
    // "comparado ao mês passado" fala do mês atual contra o anterior.
    const lastMonthMentioned = month === shiftMonth(monthOf(today), -1)
    return {
      intent: 'compare_last_month',
      month: lastMonthMentioned && !words.some((w) => MONTHS.includes(w)) ? monthOf(today) : month,
      categoryHint: categoryFrom(words, Math.max(spendAt, 0) + 1),
    }
  }

  if (spendAt !== -1 && indexOfAny(words, TOP_WORDS) !== -1) {
    // "Onde mais gastei com mercado?" fala de uma categoria só: segue abaixo.
    if (categoryFrom(words, spendAt + 1) === null)
      return { intent: 'top_categories', month, categoryHint: null }
  }

  const incomeAt = indexOfAny(words, INCOME_WORDS)
  if (incomeAt !== -1 && (spendAt === -1 || incomeAt < spendAt)) {
    return { intent: 'income_total', month, categoryHint: null }
  }

  if (spendAt !== -1) {
    const categoryHint = categoryFrom(words, spendAt + 1)
    return categoryHint === null
      ? { intent: 'spent_total', month, categoryHint: null }
      : { intent: 'spent_category', month, categoryHint }
  }
  return null
}

const ARTICLES = new Set(['o', 'a', 'os', 'as'])

/** Intenções em que trocar a categoria faz sentido numa continuação. */
const CATEGORY_INTENTS = new Set<QuestionIntent>([
  'spent_category',
  'spent_total',
  'budget_status',
  'compare_last_month',
])

/**
 * Continuação de conversa (ADR 0021): "e no mês passado?", "e com delivery?",
 * "e em março?", "e o total?". Herda o que faltar da pergunta anterior, que
 * fica só no aparelho; a IA nunca recebe a conversa. null = não é continuação
 * (ou não dá para continuar), e a frase segue o caminho normal.
 */
export function parseFollowUp(text: string, previous: Question, today: LocalDate): Question | null {
  const words = wordsOf(text)
  if (words[0] !== 'e' || words.length < 2 || words.length > 8) return null
  const rest = words.slice(1)

  const month = mentionedMonth(rest, today)
  if (month === null) return null
  let intent = previous.intent
  let categoryHint = previous.categoryHint
  let changed = month !== undefined

  const switchTo = (next: QuestionIntent, keepCategory: boolean) => {
    intent = next
    if (!keepCategory) categoryHint = null
    changed = true
  }
  if (rest.includes('saldo')) switchTo('balance', false)
  else if (INCOME_WORDS.some((w) => rest.includes(w))) switchTo('income_total', false)
  else if (rest.some((w) => w === 'orcamento' || w === 'teto' || w === 'tetos'))
    switchTo('budget_status', true)
  else if (rest.includes('total') || rest.includes('geral') || rest.includes('tudo'))
    switchTo(intent === 'spent_category' ? 'spent_total' : intent, false)
  else {
    // "e com delivery?", "e o mercado?" ou só "e delivery?".
    const bare = rest.filter((w) => !ARTICLES.has(w))
    const named =
      categoryFrom(rest, 0) ??
      // Nome curto demais ("e aí?") não acha categoria nenhuma: não é continuação.
      (bare.join(' ').length < 3 || bare.some((w) => CONNECTORS.has(w) || STOP_WORDS.has(w))
        ? null
        : bare.join(' '))
    if (named !== null) {
      if (intent === 'spent_total' || intent === 'top_categories') intent = 'spent_category'
      else if (!CATEGORY_INTENTS.has(intent)) return null
      categoryHint = named.slice(0, HINT_MAX_LENGTH)
      changed = true
    }
  }
  if (!changed) return null
  return { intent, month: month ?? previous.month, categoryHint }
}
