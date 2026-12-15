/**
 * O que o bot lê e grava no banco (RPCs da migration do bot, ADR 0018). Toda
 * chamada leva o user_id que veio do chat vinculado; o filtro por pessoa fica
 * no SQL. As respostas passam por Zod antes de chegar ao handler.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { ACCOUNT_KINDS, TRANSACTION_KINDS } from '../../../packages/core/src/ledger/kinds.ts'
import { isCents, type Cents } from '../../../packages/core/src/money.ts'
import { isLocalDate, type LocalDate } from '../../../packages/core/src/time.ts'
import {
  monitorSnapshotSchema,
  type MonitorSnapshot,
} from '../../../packages/core/src/monitors/snapshot.ts'

const cents = z.number().refine(isCents, 'precisa ser um inteiro em centavos')
const localDate = z.string().refine(isLocalDate, 'data inválida')
// O banco limita 200 caracteres; aqui conta UTF-16 (emoji vale 2), daí a folga.
const text = z.string().max(800)

export const botContextSchema = z.object({
  accounts: z.array(
    z.object({
      id: z.uuid(),
      name: text,
      kind: z.enum(ACCOUNT_KINDS),
      openingBalanceCents: cents,
    }),
  ),
  categories: z.array(
    z.object({
      id: z.uuid(),
      name: text,
      kind: z.enum(TRANSACTION_KINDS),
      parentId: z.uuid().nullable(),
      archivedAt: z.string().nullable(),
    }),
  ),
  rules: z.array(
    z.object({
      pattern: z.string(),
      categoryId: z.uuid(),
      hits: z.number().int(),
      updatedAt: z.string(),
    }),
  ),
  lastAccountId: z.uuid().nullable(),
})
export type BotContext = z.infer<typeof botContextSchema>

const balanceRowsSchema = z.array(z.object({ accountId: z.uuid(), amountCents: cents }))

export const botEntrySchema = z.object({
  id: z.uuid(),
  description: text,
  amountCents: cents,
  occurredOn: localDate,
  categoryId: z.uuid().nullable(),
  accountName: text,
  status: z.enum(['pending_review', 'confirmed']),
  source: z.string(),
})
export type BotEntry = z.infer<typeof botEntrySchema>

const reviewNextSchema = z.object({
  /** Pendentes que o bot pode revisar (inclui o item). */
  remaining: z.number().int().nonnegative(),
  /** Pendentes que só o app resolve: pagamento de fatura ou possível duplicado. */
  appOnly: z.number().int().nonnegative(),
  item: z
    .object({
      id: z.uuid(),
      description: text,
      amountCents: cents,
      occurredOn: localDate,
      categoryId: z.uuid().nullable(),
      accountName: text,
    })
    .nullable(),
})
export type ReviewNext = z.infer<typeof reviewNextSchema>

export type LinkResult = 'linked' | 'invalid' | 'chat_in_use' | 'rate_limited'
export type ConfirmResult = 'confirmed' | 'already' | 'missing' | 'invalid_category'
export type UndoResult = 'deleted' | 'missing'
export type AiGate = 'ok' | 'off' | 'rate_limited'

export interface NewEntry {
  accountId: string
  categoryId: string | null
  amountCents: Cents
  occurredOn: LocalDate
  description: string
}

export interface BotStore {
  /** true = primeira vez que este update chega. */
  claimUpdate(updateId: number): Promise<boolean>
  userForChat(chatId: number): Promise<string | null>
  linkChat(chatId: number, token: string): Promise<LinkResult>
  unlinkChat(chatId: number): Promise<boolean>
  context(userId: string): Promise<BotContext>
  balanceRows(userId: string): Promise<{ accountId: string; amountCents: Cents }[]>
  /** Lançamentos de [from, until), categorias, tetos e reembolsos. */
  monthSnapshot(userId: string, from: LocalDate, until: LocalDate): Promise<MonitorSnapshot>
  entry(userId: string, transactionId: string): Promise<BotEntry | null>
  reviewNext(userId: string, afterId: string | null): Promise<ReviewNext>
  /** Devolve o id, ou null se a conta não vale mais. */
  createEntry(userId: string, entry: NewEntry): Promise<string | null>
  confirmEntry(
    userId: string,
    transactionId: string,
    categoryId: string | null,
    pattern: string | null,
  ): Promise<ConfirmResult>
  undoEntry(userId: string, transactionId: string): Promise<UndoResult>
  /** Consentimento da IA + limite do dia (ADR 0019); conta uma chamada quando 'ok'. */
  aiAllowed(userId: string): Promise<AiGate>
  /**
   * Consentimento da transcrição + segundos do dia (fatia 13). Com `charge`,
   * conta o áudio (no mínimo 10 s) quando 'ok'; sem, só confere. Pedido
   * recusado não conta. `seconds` vai de 1 a 30.
   */
  transcriptionAllowed(userId: string, seconds: number, charge: boolean): Promise<AiGate>
}

/** Erro do banco vira exceção sem detalhe (o log da função só conta). */
function call(name: string, response: { data: unknown; error: unknown }): unknown {
  if (response.error !== null) throw new Error(`${name} falhou`)
  return response.data
}

const linkResultSchema = z.enum(['linked', 'invalid', 'chat_in_use', 'rate_limited'])
const confirmResultSchema = z.enum(['confirmed', 'already', 'missing', 'invalid_category'])
const undoResultSchema = z.enum(['deleted', 'missing'])
const aiGateSchema = z.enum(['ok', 'off', 'rate_limited'])

export function supabaseBotStore(client: SupabaseClient): BotStore {
  return {
    async claimUpdate(updateId) {
      const data = call(
        'telegram_claim_update',
        await client.rpc('telegram_claim_update', { p_update_id: updateId }),
      )
      return z.boolean().parse(data)
    },
    async userForChat(chatId) {
      const data = call(
        'telegram_user_for_chat',
        await client.rpc('telegram_user_for_chat', { p_chat_id: chatId }),
      )
      return z.uuid().nullable().parse(data)
    },
    async linkChat(chatId, token) {
      const data = call(
        'telegram_link_chat',
        await client.rpc('telegram_link_chat', { p_chat_id: chatId, p_token: token }),
      )
      return linkResultSchema.parse(data)
    },
    async unlinkChat(chatId) {
      const data = call(
        'telegram_unlink_chat',
        await client.rpc('telegram_unlink_chat', { p_chat_id: chatId }),
      )
      return z.boolean().parse(data)
    },
    async context(userId) {
      const data = call('bot_context', await client.rpc('bot_context', { p_user_id: userId }))
      return botContextSchema.parse(data)
    },
    async balanceRows(userId) {
      const data = call(
        'bot_balance_rows',
        await client.rpc('bot_balance_rows', { p_user_id: userId }),
      )
      return balanceRowsSchema.parse(data)
    },
    async monthSnapshot(userId, from, until) {
      const data = call(
        'monitor_snapshot',
        await client.rpc('monitor_snapshot', { p_user_id: userId, p_from: from, p_until: until }),
      )
      return monitorSnapshotSchema.parse(data)
    },
    async entry(userId, transactionId) {
      const data = call(
        'bot_entry',
        await client.rpc('bot_entry', { p_user_id: userId, p_transaction_id: transactionId }),
      )
      return botEntrySchema.nullable().parse(data)
    },
    async reviewNext(userId, afterId) {
      const data = call(
        'bot_review_next',
        await client.rpc('bot_review_next', { p_user_id: userId, p_after_id: afterId }),
      )
      return reviewNextSchema.parse(data)
    },
    async createEntry(userId, entry) {
      const data = call(
        'bot_create_entry',
        await client.rpc('bot_create_entry', {
          p_user_id: userId,
          p_account_id: entry.accountId,
          p_category_id: entry.categoryId,
          p_amount_cents: entry.amountCents,
          p_occurred_on: entry.occurredOn,
          p_description: entry.description,
        }),
      )
      return z.uuid().nullable().parse(data)
    },
    async confirmEntry(userId, transactionId, categoryId, pattern) {
      const data = call(
        'bot_confirm_entry',
        await client.rpc('bot_confirm_entry', {
          p_user_id: userId,
          p_transaction_id: transactionId,
          p_category_id: categoryId,
          p_pattern: pattern,
        }),
      )
      return confirmResultSchema.parse(data)
    },
    async undoEntry(userId, transactionId) {
      const data = call(
        'bot_undo_entry',
        await client.rpc('bot_undo_entry', { p_user_id: userId, p_transaction_id: transactionId }),
      )
      return undoResultSchema.parse(data)
    },
    async aiAllowed(userId) {
      const data = call('bot_ai_allowed', await client.rpc('bot_ai_allowed', { p_user_id: userId }))
      return aiGateSchema.parse(data)
    },
    async transcriptionAllowed(userId, seconds, charge) {
      const data = call(
        'bot_transcription_allowed',
        await client.rpc('bot_transcription_allowed', {
          p_user_id: userId,
          p_seconds: seconds,
          p_charge: charge,
        }),
      )
      return aiGateSchema.parse(data)
    },
  }
}
