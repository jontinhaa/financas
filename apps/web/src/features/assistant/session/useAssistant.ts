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
  parseEntryPhrase,
  parseFollowUp,
  parseQuestion,
  questionFromAi,
  questionRange,
  renderAnswer,
  resolveEntryParts,
  toLocalDate,
  type AiInterpretation,
  type LocalDate,
  type ParsedEntry,
  type PhraseContext,
  type PhraseFailure,
  type Question,
} from '@financas/core'
import { useCallback } from 'react'

import { formatBRL } from '../../../lib/format.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import type { LedgerErrorCode, LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Category } from '../../ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { aiNote, phraseFailureMessage, questionFailureMessage } from '../domain/texts.ts'

export type AskOutcome =
  | { kind: 'entry'; entry: ParsedEntry; byAi: boolean }
  /** `question` é o que foi respondido: o chat guarda para entender "e no mês passado?". */
  | { kind: 'answer'; text: string; byAi: boolean; question: Question }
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

async function askEntry(
  gateway: LedgerGateway,
  text: string,
  today: LocalDate,
  accounts: readonly Account[],
  categories: readonly Category[],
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
  if (!AI_CAN_HELP.has(parsed.reason)) return { kind: 'failure', message: failure }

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

async function askQuestion(
  gateway: LedgerGateway,
  text: string,
  today: LocalDate,
  accounts: readonly Account[],
  categories: readonly Category[],
): Promise<AskOutcome> {
  let question: Question | null = parseQuestion(text, today)
  let byAi = false
  if (question === null) {
    const ai = await interpret(gateway, 'question', text)
    if (!ai.ok) return { kind: 'failure', message: questionFailureMessage(ai.error) }
    question = ai.value.task === 'question' ? questionFromAi(ai.value.result, today) : null
    if (question === null)
      return { kind: 'failure', message: questionFailureMessage('not_understood') }
    byAi = true
  }
  return answerFor(gateway, question, byAi, today, accounts, categories)
}

/** Lê o que a resposta precisa (com a RLS da pessoa) e o core calcula. */
async function answerFor(
  gateway: LedgerGateway,
  question: Question,
  byAi: boolean,
  today: LocalDate,
  accounts: readonly Account[],
  categories: readonly Category[],
): Promise<AskOutcome> {
  const range = questionRange(question)
  const [transactions, budgets, reimbursements, amounts] = await Promise.all([
    gateway.listTransactionsBetween(range.first, range.nextFirst),
    gateway.listBudgets(),
    gateway.listReimbursements(),
    question.intent === 'balance'
      ? gateway.listAllAmounts()
      : Promise.resolve({ ok: true as const, value: [] }),
  ])
  const failed = (error: LedgerErrorCode): AskOutcome => ({
    kind: 'failure',
    message: questionFailureMessage(error),
  })
  if (!transactions.ok) return failed(transactions.error)
  if (!budgets.ok) return failed(budgets.error)
  if (!reimbursements.ok) return failed(reimbursements.error)
  if (!amounts.ok) return failed(amounts.error)
  const answer = answerQuestion(question, {
    today,
    categories,
    transactions: transactions.value,
    budgets: budgets.value,
    reimbursements: reimbursements.value,
    balances: { accounts: accounts.filter((a) => a.archivedAt === null), rows: amounts.value },
  })
  const reply = renderAnswer(answer, {
    today,
    money: formatBRL,
    categoryName: categoryLabel(categories),
  })
  return { kind: 'answer', text: reply, byAi, question }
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
    (text: string, previous: Question | null = null): Promise<AskOutcome> => {
      const today = toLocalDate(new Date())
      const followUp = previous === null ? null : parseFollowUp(text, previous, today)
      if (followUp !== null) return answerFor(gateway, followUp, false, today, accounts, categories)
      return classifyText(text) === 'question'
        ? askQuestion(gateway, text, today, accounts, categories)
        : askEntry(gateway, text, today, accounts, categories)
    },
    [gateway, accounts, categories],
  )
}
