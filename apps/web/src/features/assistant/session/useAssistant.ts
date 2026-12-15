/**
 * A caixa "Lance ou pergunte" (ADR 0009 e 0019): o core tenta primeiro, no
 * próprio aparelho. Só o que ele não entende vai para a IA, e só se a pessoa
 * ligou. A IA devolve a leitura; quem confere (Zod), resolve conta e
 * categoria e calcula é o core. Nenhum dado do banco sai daqui para a IA.
 */
import {
  aiInterpretationSchema,
  answerQuestion,
  classifyText,
  entryPartsFromAi,
  looksLikeQuestion,
  monthOf,
  parseEntryPhrase,
  parseFollowUp,
  parseQuestionDetailed,
  questionFromAi,
  questionRange,
  renderAnswer,
  resolveEntryParts,
  toLocalDate,
  type AiInterpretation,
  type Answer,
  type LocalDate,
  type MonthForecast,
  type ParsedEntry,
  type PhraseContext,
  type PhraseFailure,
  type Question,
} from '@financas/core'
import { useCallback } from 'react'

import { formatBRL } from '../../../lib/format.ts'
import { loadDashboard } from '../../dashboard/session/loadDashboard.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import type { LedgerErrorCode, LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Category } from '../../ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import {
  aiNote,
  bareTextFailureMessage,
  phraseFailureMessage,
  questionFailureMessage,
} from '../domain/texts.ts'

export type AskOutcome =
  | { kind: 'entry'; entry: ParsedEntry; byAi: boolean }
  /**
   * `question` é o que foi respondido: o chat guarda para entender "e no mês
   * passado?". `answer` diz se é pergunta de volta (com opções). `partial` =
   * o parser entendeu só parte e a IA não pôde ajudar (ADR 0023).
   */
  | {
      kind: 'answer'
      text: string
      byAi: boolean
      partial: boolean
      question: Question
      answer: Answer
    }
  | { kind: 'failure'; message: string }

/** Falhas em que a IA pode ajudar: o parser não achou o valor ou o que foi. */
const AI_CAN_HELP = new Set<PhraseFailure>(['no_amount', 'ambiguous_amount', 'no_description'])

/** "Casa › Luz" para subcategoria. */
export function categoryLabel(categories: readonly Category[]) {
  const byId = new Map(categories.map((c) => [c.id, c]))
  return (id: string): string => {
    const category = byId.get(id)
    if (category === undefined) return 'categoria apagada'
    const parent = category.parentId === null ? undefined : byId.get(category.parentId)
    return parent === undefined ? category.name : `${parent.name} › ${category.name}`
  }
}

/** Chama a função assistant e confere a resposta (Zod do core). */
async function interpret(
  gateway: LedgerGateway,
  task: AiInterpretation['task'],
  text: string,
): Promise<LedgerResult<AiInterpretation>> {
  const reply = await gateway.interpretWithAi(task, text)
  if (!reply.ok) return reply
  const parsed = aiInterpretationSchema.safeParse(reply.value)
  if (!parsed.success || parsed.data.task !== task) return { ok: false, error: 'ai_unavailable' }
  return { ok: true, value: parsed.data }
}

function withNote(message: string, error: LedgerErrorCode): string {
  const note = aiNote(error)
  return note === null ? message : `${message} ${note}`
}

/** `allowAi: false`: só o parser local (texto compartilhado, fatia 13b). */
export interface AskOptions {
  allowAi?: boolean
}

async function askEntry(
  gateway: LedgerGateway,
  text: string,
  today: LocalDate,
  accounts: readonly Account[],
  categories: readonly Category[],
  allowAi: boolean,
): Promise<AskOutcome> {
  const active = accounts.filter((a) => a.archivedAt === null)
  const rules = await gateway.listRules()
  const context: PhraseContext = {
    today,
    accounts: active.map((a) => ({ id: a.id, name: a.name })),
    categories,
    rules: rules.ok ? rules.value : [],
    // No app não há "última conta" como no bot: com uma conta só, é ela.
    fallbackAccountId: active.length === 1 ? (active[0]?.id ?? null) : null,
  }
  const names = active.map((a) => a.name)
  const parsed = parseEntryPhrase(text, context)
  if (parsed.ok) return { kind: 'entry', entry: parsed.entry, byAi: false }
  const failure = phraseFailureMessage(parsed.reason, names)
  if (!AI_CAN_HELP.has(parsed.reason) || !allowAi) return { kind: 'failure', message: failure }

  const ai = await interpret(gateway, 'entry', text)
  if (!ai.ok) return { kind: 'failure', message: withNote(failure, ai.error) }
  const parts = ai.value.task === 'entry' ? entryPartsFromAi(ai.value.result) : null
  const resolved = parts === null ? null : resolveEntryParts(parts, context)
  if (!resolved?.ok) {
    return {
      kind: 'failure',
      message: phraseFailureMessage(resolved?.reason ?? parsed.reason, names),
    }
  }
  return { kind: 'entry', entry: resolved.entry, byAi: true }
}

/** Respondida no aparelho, sem IA. */
const LOCAL = { byAi: false, partial: false }

async function askQuestion(
  gateway: LedgerGateway,
  text: string,
  today: LocalDate,
  accounts: readonly Account[],
  categories: readonly Category[],
  allowAi: boolean,
): Promise<AskOutcome> {
  const parsed = parseQuestionDetailed(text, today)
  let question: Question | null = parsed?.question ?? null
  let byAi = false
  let partial = false
  // Sem leitura local, ou com palavra que o parser não conhece: a IA tenta.
  if (parsed === null || parsed.leftover.length > 0) {
    const ai: LedgerResult<AiInterpretation> = allowAi
      ? await interpret(gateway, 'question', text)
      : { ok: false, error: 'ai_off' }
    const fromAi =
      ai.ok && ai.value.task === 'question' ? questionFromAi(ai.value.result, today) : null
    if (fromAi !== null) {
      question = fromAi
      byAi = true
    } else if (question === null) {
      const error = ai.ok ? 'not_understood' : ai.error
      return {
        kind: 'failure',
        message: looksLikeQuestion(text)
          ? questionFailureMessage(error)
          : bareTextFailureMessage(error),
      }
    } else {
      partial = true
    }
  }
  if (question === null)
    return { kind: 'failure', message: questionFailureMessage('not_understood') }
  return answerFor(gateway, question, { byAi, partial }, today, accounts, categories)
}

/** Intenções que precisam do painel do mês calculado (previsão). */
const NEEDS_DASHBOARD = new Set<Question['intent']>(['forecast', 'safe_to_spend'])

/** A previsão do mês atual; null quando não se aplica. Falha de leitura volta como erro. */
async function forecastFor(
  gateway: LedgerGateway,
  question: Question,
  today: LocalDate,
  accounts: readonly Account[],
  categories: readonly Category[],
): Promise<LedgerResult<MonthForecast | null>> {
  if (!NEEDS_DASHBOARD.has(question.intent) || question.month !== monthOf(today))
    return { ok: true, value: null }
  const dashboard = await loadDashboard(gateway, {
    month: question.month,
    today,
    accounts,
    categories,
  })
  return dashboard.ok ? { ok: true, value: dashboard.value.forecast } : dashboard
}

/** Lê o que a resposta precisa (com a RLS da pessoa) e o core calcula. */
async function answerFor(
  gateway: LedgerGateway,
  question: Question,
  how: { byAi: boolean; partial: boolean },
  today: LocalDate,
  accounts: readonly Account[],
  categories: readonly Category[],
): Promise<AskOutcome> {
  const range = questionRange(question)
  const [transactions, budgets, reimbursements, amounts, tags, forecast] = await Promise.all([
    gateway.listTransactionsBetween(range.first, range.nextFirst),
    gateway.listBudgets(),
    gateway.listReimbursements(),
    question.intent === 'balance'
      ? gateway.listAllAmounts()
      : Promise.resolve({ ok: true as const, value: [] }),
    gateway.listTags(),
    forecastFor(gateway, question, today, accounts, categories),
  ])
  const failed = (error: LedgerErrorCode): AskOutcome => ({
    kind: 'failure',
    message: questionFailureMessage(error),
  })
  if (!transactions.ok) return failed(transactions.error)
  if (!budgets.ok) return failed(budgets.error)
  if (!reimbursements.ok) return failed(reimbursements.error)
  if (!amounts.ok) return failed(amounts.error)
  if (!forecast.ok) return failed(forecast.error)
  const answer = answerQuestion(question, {
    today,
    categories,
    transactions: transactions.value,
    budgets: budgets.value,
    reimbursements: reimbursements.value,
    balances: { accounts: accounts.filter((a) => a.archivedAt === null), rows: amounts.value },
    // Sem tags (falha de leitura), a busca segue pelos outros nomes.
    tags: tags.ok ? tags.value : [],
    accounts: accounts.filter((a) => a.archivedAt === null),
    forecast: forecast.value,
  })
  const reply = renderAnswer(answer, {
    today,
    money: formatBRL,
    categoryName: categoryLabel(categories),
  })
  return { kind: 'answer', text: reply, ...how, question, answer }
}

/**
 * `previous` é a última pergunta respondida na conversa (só no chat do
 * Financin, ADR 0021). Continuação como "e no mês passado?" herda dela, no
 * aparelho: a IA nunca recebe a conversa.
 */
export function useAssistant() {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  return useCallback(
    (
      text: string,
      previous: Question | null = null,
      options: AskOptions = {},
    ): Promise<AskOutcome> => {
      const today = toLocalDate(new Date())
      const allowAi = options.allowAi ?? true
      const followUp = previous === null ? null : parseFollowUp(text, previous, today)
      if (followUp !== null) return answerFor(gateway, followUp, LOCAL, today, accounts, categories)
      return classifyText(text) === 'question'
        ? askQuestion(gateway, text, today, accounts, categories, allowAi)
        : askEntry(gateway, text, today, accounts, categories, allowAi)
    },
    [gateway, accounts, categories],
  )
}

/**
 * Responde uma pergunta já pronta, sem parser nem IA: o toque num botão do
 * Financin (opção da pergunta de volta ou próxima pergunta, ADR 0023).
 */
export function useAnswerQuestion() {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  return useCallback(
    (question: Question): Promise<AskOutcome> =>
      answerFor(gateway, question, LOCAL, toLocalDate(new Date()), accounts, categories),
    [gateway, accounts, categories],
  )
}
