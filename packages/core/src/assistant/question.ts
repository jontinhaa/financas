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
import { mentionedSpan, type QuestionSpan } from './span.ts'
import type { Subject } from './subject.ts'

export const QUESTION_INTENTS = [
  'spent_category',
  'spent_total',
  'income_total',
  'balance',
  'budget_status',
  'compare_last_month',
  'top_categories',
  'forecast',
  'safe_to_spend',
  'list_transactions',
  'biggest_expenses',
  'upcoming',
] as const
export type QuestionIntent = (typeof QUESTION_INTENTS)[number]

export const QUESTION_PERIODS = ['this_month', 'last_month', 'month'] as const

/** Como a pessoa chamou a categoria ("mercado"). Até 40, o tamanho do nome. */
const HINT_MAX_LENGTH = 40

export interface Question {
  intent: QuestionIntent
  month: YearMonth
  /**
   * Como a pessoa chamou o assunto (categoria, loja, pessoa ou tag); null =
   * não citou. O core resolve no aparelho (subject.ts).
   */
  categoryHint: string | null
  /** Assunto já resolvido (veio de um botão): não passa pela busca de novo. */
  subject?: Subject
  /** Período que não é um mês ("hoje", "semana passada"); vale no lugar de `month`. */
  span?: QuestionSpan
}

/** Intenções que sabem somar um período qualquer. */
const SPAN_INTENTS = new Set<QuestionIntent>([
  'spent_category',
  'spent_total',
  'income_total',
  'top_categories',
  'list_transactions',
  'biggest_expenses',
])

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

/** Palavras que encerram o nome do assunto ("de gastos", "com mercado e lançamentos"). */
const SUBJECT_BREAKS = new Set([
  ...SPEND_WORDS,
  ...INCOME_WORDS,
  'gastar',
  'lancamento',
  'lancamentos',
  'compra',
  'compras',
  'extrato',
  'previsao',
])

/**
 * Tempo que o parser não sabe medir (só entende meses). Encerra o assunto
 * ("com a bia ontem" é "bia") e fica na sobra, para a IA tentar.
 */
const TIME_WORDS = new Set([
  'ontem',
  'anteontem',
  'amanha',
  'semana',
  'semanas',
  'passada',
  'dia',
  'dias',
  'quinzena',
])

const FORECAST_WORDS = ['previsao', 'prever', 'previsto', 'prevista', 'projecao']
const LIST_WORDS = ['lancamento', 'lancamentos', 'extrato', 'listar', 'lista', 'liste']
const EXPENSIVE_WORDS = ['caro', 'cara', 'caros', 'caras']

/**
 * Tudo o que o parser sabe ler. Palavra fora daqui (e fora do assunto) é
 * sobra: o parser entendeu só parte da frase (ADR 0023).
 */
const KNOWN_WORDS = new Set([
  ...STOP_WORDS,
  ...CONNECTORS,
  ...SPEND_WORDS,
  ...INCOME_WORDS,
  ...SUBJECT_BREAKS,
  ...FORECAST_WORDS,
  ...LIST_WORDS,
  ...EXPENSIVE_WORDS,
  'onde',
  'mais',
  'maior',
  'maiores',
  'menos',
  'quanto',
  'quanta',
  'quantos',
  'quantas',
  'qual',
  'quais',
  'como',
  'quando',
  'cade',
  'voce',
  'vc',
  'me',
  'mim',
  'se',
  'isso',
  'aqui',
  'ai',
  'la',
  'um',
  'uma',
  'uns',
  'umas',
  'mostra',
  'mostre',
  'mostrar',
  'ver',
  'diz',
  'diga',
  'fala',
  'fale',
  'sabe',
  'saber',
  'foi',
  'foram',
  'tenho',
  'tive',
  'tem',
  'estou',
  'esta',
  'estao',
  'to',
  'ta',
  'vai',
  'vou',
  'ir',
  'vamos',
  'sera',
  'seria',
  'pode',
  'posso',
  'consigo',
  'da',
  'dar',
  'ainda',
  'falta',
  'faltam',
  'sobra',
  'sobrar',
  'sobrando',
  'fim',
  'final',
  'fechar',
  'fecho',
  'total',
  'tudo',
  'geral',
  'muito',
  'pouco',
  'dinheiro',
  'valor',
  'saldo',
  'orcamento',
  'teto',
  'tetos',
  'meses',
  'alto',
  'alta',
  'comprei',
  'gastando',
  'vem',
  'vence',
  'vencem',
  'vencer',
  'pagar',
  'conta',
  'contas',
  'proxima',
  'proximas',
  'proximo',
  'proximos',
  'fatura',
  'faturas',
  'pagamentos',
  'livre',
])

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
        TIME_WORDS.has(word) ||
        // "com compras" é a categoria Compras; "com mercado e compras" para antes.
        (SUBJECT_BREAKS.has(word) && picked.length > 0) ||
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

/** Uma pergunta lida e as palavras que o parser não usou. */
export interface ParsedQuestion {
  question: Question
  /** Palavras que o parser não conhece e que não são o assunto. Vazia = entendeu tudo. */
  leftover: string[]
}

/**
 * Entende as perguntas comuns, sem IA, e diz o que sobrou (ADR 0023). Com
 * sobra, o app tenta a IA antes de responder: o parser pode ter entendido só
 * metade ("previsão de gastos" não é o mesmo que "gastos"). null = não entendeu.
 */
export function parseQuestionDetailed(text: string, today: LocalDate): ParsedQuestion | null {
  const words = wordsOf(text)
  const read = detectWithSpan(words, today)
  if (read === null) return null
  const { question } = read
  const subject = new Set(question.categoryHint === null ? [] : wordsOf(question.categoryHint))
  const leftover = read.words.filter(
    (w, i) =>
      !(w === 'dia' && read.words[i - 1] === 'por') &&
      !KNOWN_WORDS.has(w) &&
      !subject.has(w) &&
      !w.startsWith('compar') &&
      !/^\d+$/.test(w),
  )
  return { question, leftover }
}

/** Entende as perguntas comuns, sem IA. null = não entendeu. */
export function parseQuestion(text: string, today: LocalDate): Question | null {
  return parseQuestionDetailed(text, today)?.question ?? null
}

/** Com "hoje" ou "semana passada", a pergunta vale para aquele período. */
function detectWithSpan(
  words: readonly string[],
  today: LocalDate,
): { question: Question; words: readonly string[] } | null {
  const found = mentionedMonth(words, today) === undefined ? mentionedSpan(words, today) : null
  if (found !== null) {
    const question = detect(found.rest, today)
    if (question !== null && SPAN_INTENTS.has(question.intent)) {
      return { question: { ...question, span: found.span }, words: found.rest }
    }
    // Previsão, saldo e "o que vem aí" são sempre de hoje em diante.
    if (question !== null && FORWARD_INTENTS.has(question.intent)) {
      return { question, words: found.rest }
    }
  }
  const question = detect(words, today)
  return question === null ? null : { question, words }
}

const FORWARD_INTENTS = new Set<QuestionIntent>(['balance', 'safe_to_spend', 'upcoming'])

function detect(words: readonly string[], today: LocalDate): Question | null {
  if (words.length === 0) return null
  const month = monthFrom(words, today)
  if (month === null) return null
  const text = ` ${words.join(' ')} `

  // "Quanto ainda posso gastar (com mercado)?"
  if (
    / (posso|pode|consigo|da pra|da para) gastar | ainda posso | livre por dia | por dia /.test(
      text,
    )
  ) {
    const at = words.indexOf('gastar')
    return {
      intent: 'safe_to_spend',
      month,
      categoryHint: at === -1 ? null : categoryFrom(words, at + 1),
    }
  }

  // "O que vem aí?", "quais as próximas contas?", "o que vence essa semana?"
  if (
    / (vem ai|vencem?|vencer|vou pagar|contas? a pagar|para pagar|pra pagar) /.test(text) ||
    / proxim[ao]s (contas|gastos|faturas|pagamentos|dias) /.test(text)
  ) {
    return { intent: 'upcoming', month: monthOf(today), categoryHint: null }
  }

  if (
    FORECAST_WORDS.some((w) => words.includes(w)) ||
    / (fim|final) do mes | vai sobrar | vou fechar | vai fechar /.test(text)
  ) {
    return { intent: 'forecast', month, categoryHint: null }
  }

  // "Qual meu maior gasto?", "compra mais cara". "Maiores gastos" (plural) é por categoria.
  if (
    / maior (gasto|compra|despesa) | maiores compras /.test(text) ||
    EXPENSIVE_WORDS.some((w) => words.includes(w)) ||
    / (gasto|compra|despesa) mais alt[oa] /.test(text)
  ) {
    return { intent: 'biggest_expenses', month, categoryHint: categoryFrom(words, 0) }
  }

  // "O que gastei com a Bia?", "lançamentos de delivery", "extrato do inter".
  if (
    LIST_WORDS.some((w) => words.includes(w)) ||
    / o que (eu )?(gastei|comprei|paguei) /.test(text) ||
    / quais (foram )?(os |as |meus |minhas )?(gastos|compras|despesas) /.test(text)
  ) {
    return { intent: 'list_transactions', month, categoryHint: categoryFrom(words, 0) }
  }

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
  'list_transactions',
  'biggest_expenses',
  'safe_to_spend',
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
  let rest: string[] = words.slice(1)

  const month = mentionedMonth(rest, today)
  if (month === null) return null
  // "e ontem?", "e na semana passada?": troca só o período.
  const spanned = month === undefined ? mentionedSpan(rest, today) : null
  if (spanned !== null) {
    if (!SPAN_INTENTS.has(previous.intent)) return null
    rest = spanned.rest
  }
  let intent = previous.intent
  let categoryHint = previous.categoryHint
  let changed = month !== undefined || spanned !== null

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
  const span = spanned?.span ?? (month === undefined ? previous.span : undefined)
  const next: Question = {
    intent,
    month: month ?? previous.month,
    categoryHint,
    ...(span !== undefined && SPAN_INTENTS.has(intent) && { span }),
  }
  // Mesmo assunto da anterior: o que já foi resolvido (um botão escolhido) vale de novo.
  return previous.subject !== undefined && categoryHint === previous.categoryHint
    ? { ...next, subject: previous.subject }
    : next
}

/** Resposta a uma pergunta de volta tem poucas palavras ("a minha namorada"). */
const CLARIFY_REPLY_MAX_WORDS = 6

/**
 * Resposta curta à pergunta de volta do Financin (ADR 0023): "Não achei
 * 'lia moraes'. É algum deles?" → "a minha namorada". Devolve a pergunta
 * pendente com o assunto novo, para o core procurar de novo. null = não
 * parece resposta (tem valor, é pergunta nova ou é longa): segue o caminho
 * normal.
 */
export function replyToClarify(text: string, pending: Question, today: LocalDate): Question | null {
  const trimmed = text.trim()
  const words = wordsOf(trimmed)
  if (words.length === 0 || words.length > CLARIFY_REPLY_MAX_WORDS) return null
  if (/\d/.test(trimmed) || trimmed.endsWith('?')) return null
  if (parseQuestion(trimmed, today) !== null) return null
  // Sem o `subject` da pendente: o assunto novo é procurado de novo.
  return {
    intent: pending.intent,
    month: pending.month,
    categoryHint: trimmed.slice(0, HINT_MAX_LENGTH),
    ...(pending.span !== undefined && { span: pending.span }),
  }
}
