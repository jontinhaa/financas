/**
 * As duas tarefas da IA (ADR 0019): ler uma frase de lançamento e traduzir uma
 * pergunta. Cada uma tem um prompt fixo, o JSON Schema que vai para o
 * provedor (modo `strict`) e o Zod que confere o que voltou.
 *
 * O prompt não leva nada da pessoa: nem contas, nem categorias, nem valores
 * do banco (regra 5 do AGENTS.md). A mensagem da pessoa vai sozinha, já
 * mascarada (redact.ts). A IA devolve só texto; o core decide o resto.
 */
import { z } from 'zod'

import { TRANSACTION_KINDS } from '../ledger/kinds.ts'
import type { EntryParts } from '../phrase/entryPhrase.ts'
import {
  AI_TEXT_MAX_LENGTH,
  aiQuestionSchema,
  QUESTION_INTENTS,
  QUESTION_PERIODS,
  type AiQuestion,
} from './question.ts'

export const AI_TASKS = ['entry', 'question'] as const
export type AiTask = (typeof AI_TASKS)[number]

/** O que a IA devolve para uma frase de lançamento. */
export const aiEntrySchema = z.strictObject({
  understood: z.boolean(),
  kind: z.enum(TRANSACTION_KINDS),
  amountText: z.string().trim().max(AI_TEXT_MAX_LENGTH),
  description: z.string().trim().max(AI_TEXT_MAX_LENGTH),
  accountHint: z.string().trim().min(1).max(AI_TEXT_MAX_LENGTH).nullable(),
  dateHint: z.string().trim().min(1).max(AI_TEXT_MAX_LENGTH).nullable(),
})

/** Descrição longa demais é cortada na última palavra inteira, sem recusar a resposta. */
export const AI_DESCRIPTION_MAX_LENGTH = 80

function clipDescription(text: string): string {
  if (text.length <= AI_DESCRIPTION_MAX_LENGTH) return text
  const cut = text.slice(0, AI_DESCRIPTION_MAX_LENGTH + 1)
  const space = cut.lastIndexOf(' ')
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, AI_DESCRIPTION_MAX_LENGTH)).trim()
}
export type AiEntry = z.infer<typeof aiEntrySchema>

/** A frase em partes, ou null quando a IA também não entendeu. */
export function entryPartsFromAi(ai: AiEntry): EntryParts | null {
  if (!ai.understood || ai.amountText === '' || ai.description === '') return null
  return {
    kind: ai.kind,
    amountText: ai.amountText,
    description: clipDescription(ai.description),
    accountHint: ai.accountHint,
    dateHint: ai.dateHint,
  }
}

type JsonSchema = Record<string, unknown>

const nullableString: JsonSchema = { type: ['string', 'null'] }

const ENTRY_JSON_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['understood', 'kind', 'amountText', 'description', 'accountHint', 'dateHint'],
  properties: {
    understood: { type: 'boolean' },
    kind: { type: 'string', enum: [...TRANSACTION_KINDS] },
    amountText: { type: 'string' },
    description: { type: 'string' },
    accountHint: nullableString,
    dateHint: nullableString,
  },
}

const QUESTION_JSON_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'period', 'month', 'categoryHint'],
  properties: {
    intent: { type: 'string', enum: [...QUESTION_INTENTS, 'unknown'] },
    period: { type: 'string', enum: [...QUESTION_PERIODS] },
    month: nullableString,
    categoryHint: nullableString,
  },
}

const ENTRY_PROMPT = `Você lê uma frase em português do Brasil que registra um gasto ou uma receita e devolve as partes em JSON.
Campos:
- understood: false se a frase não registra um gasto ou receita com valor.
- kind: "income" para dinheiro que entrou (recebi, ganhei, salário, Pix recebido); senão "expense".
- amountText: o valor em algarismos no formato brasileiro, sem "R$" (ex.: "32", "32,50", "1.200"). Valor escrito por extenso vira algarismos ("trinta e dois" -> "32"). Nunca invente um valor.
- description: o que foi comprado ou recebido, curto, sem o valor, a data e a conta (ex.: "Almoço", "Uber", "Freela").
- accountHint: a conta ou o banco citado, como a pessoa escreveu (ex.: "inter", "nubank"); null se não citou.
- dateHint: a data como "hoje", "ontem", "anteontem", "dia 5" ou "05/12"; null se não citou.
Responda só o JSON.`

const QUESTION_PROMPT = `Você traduz uma pergunta em português do Brasil sobre finanças pessoais numa consulta em JSON. Você não sabe nenhum valor: só classifica.
Campos:
- intent: "spent_category" (quanto gastou com algo: categoria, loja, pessoa ou tag), "spent_total" (gasto total), "income_total" (receita total), "balance" (saldo), "budget_status" (orçamento ou teto), "compare_last_month" (comparar com o mês anterior), "top_categories" (em que categorias mais gastou), "forecast" (previsão do mês, quanto vai sobrar no fim do mês), "safe_to_spend" (quanto ainda pode gastar), "list_transactions" (quais foram os gastos, ver os lançamentos), "biggest_expenses" (o maior gasto, as compras mais caras) ou "unknown".
- period: "this_month" (padrão), "last_month" ou "month".
- month: "AAAA-MM" quando period for "month"; senão null.
- categoryHint: o assunto como a pessoa escreveu, sem artigo nem possessivo (ex.: "mercado", "delivery", "uber", "namorada"); null se não citou.
Responda só o JSON.`

export interface AiTaskDefinition<T> {
  name: string
  system: string
  jsonSchema: JsonSchema
  schema: z.ZodType<T>
}

export const AI_TASK_DEFINITIONS: {
  entry: AiTaskDefinition<AiEntry>
  question: AiTaskDefinition<AiQuestion>
} = {
  entry: {
    name: 'entry',
    system: ENTRY_PROMPT,
    jsonSchema: ENTRY_JSON_SCHEMA,
    schema: aiEntrySchema,
  },
  question: {
    name: 'question',
    system: QUESTION_PROMPT,
    jsonSchema: QUESTION_JSON_SCHEMA,
    schema: aiQuestionSchema,
  },
}

/** O que a função `assistant` devolve ao app: a tarefa e a leitura já validada. */
export const aiInterpretationSchema = z.discriminatedUnion('task', [
  z.strictObject({ task: z.literal('entry'), result: aiEntrySchema }),
  z.strictObject({ task: z.literal('question'), result: aiQuestionSchema }),
])
export type AiInterpretation = z.infer<typeof aiInterpretationSchema>
