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
import { WISH_STATUSES, type WishDecision } from '../../../packages/core/src/purchase/wishes.ts'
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

export const cardSnapshotSchema = z.array(
  z.object({
    id: z.uuid(),
    name: text,
    closingDay: z.number().int().min(1).max(31),
    dueDay: z.number().int().min(1).max(31),
    limitCents: cents.nullable(),
    openingBalanceCents: cents,
    entries: z.array(
      z.object({
        occurredOn: localDate,
        amountCents: cents,
        transferId: z.uuid().nullable(),
        // z.guid: o grupo das parcelas da fatura do Inter vem de md5(...)::uuid, sem versão RFC.
        installmentGroupId: z.guid().nullable(),
        // Opcionais: a função sobe antes da migration que manda os dois (ADR 0042).
        installmentNumber: z.number().int().positive().nullable().default(null),
        installmentCount: z.number().int().positive().nullable().default(null),
        description: text.nullable(),
      }),
    ),
  }),
)
export type BotCard = z.infer<typeof cardSnapshotSchema>[number]

const wishStatus = z.enum(WISH_STATUSES)
export const botWishSchema = z.object({
  id: z.uuid(),
  title: text,
  amountCents: cents,
  installmentCount: z.number().int().min(1).max(48).nullable(),
  accountId: z.uuid().nullable(),
  status: wishStatus,
  remindOn: localDate,
  decidedOn: localDate.nullable(),
})
export type BotWish = z.infer<typeof botWishSchema>

const wishListSchema = z.array(
  z.object({
    id: z.uuid(),
    title: text,
    amountCents: cents,
    status: wishStatus,
    remindOn: localDate,
    decidedOn: localDate.nullable(),
  }),
)
export type BotWishLine = z.infer<typeof wishListSchema>[number]

const createdWishSchema = z
  .object({
    id: z.uuid(),
    title: text,
    amountCents: cents,
    remindOn: localDate,
    status: wishStatus,
  })
  .nullable()

const decidedWishSchema = z
  .object({
    changed: z.boolean(),
    id: z.uuid(),
    title: text,
    amountCents: cents,
    installmentCount: z.number().int().min(1).max(48).nullable(),
    accountId: z.uuid().nullable(),
    status: wishStatus,
    decidedOn: localDate.nullable(),
  })
  .nullable()
export type DecidedWish = NonNullable<z.infer<typeof decidedWishSchema>>

export interface NewWish {
  id: string
  title: string
  amountCents: Cents
  installmentCount: number | null
  accountId: string | null
}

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

  /** Cartões ativos com todos os lançamentos, para o "Cabe no bolso?" (ADR 0026). */
  cardSnapshot(userId: string): Promise<BotCard[]>
  /** Guarda o desejo; null = a conta não vale (ou o id já é de outra pessoa). */
  createWish(userId: string, wish: NewWish): Promise<{ remindOn: LocalDate } | null>
  wish(userId: string, wishId: string): Promise<BotWish | null>
  /** Abertos e decididos nos últimos 400 dias. */
  wishes(userId: string): Promise<BotWishLine[]>
  undoWish(userId: string, wishId: string): Promise<UndoResult>
  /** null = o desejo não existe (ou é de outra pessoa). */
  decideWish(userId: string, wishId: string, status: WishDecision): Promise<DecidedWish | null>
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
    async cardSnapshot(userId) {
      const data = call(
        'bot_card_snapshot',
        await client.rpc('bot_card_snapshot', { p_user_id: userId }),
      )
      return cardSnapshotSchema.parse(data)
    },
    async createWish(userId, wish) {
      const data = call(
        'bot_create_wish',
        await client.rpc('bot_create_wish', {
          p_user_id: userId,
          p_id: wish.id,
          p_title: wish.title,
          p_amount_cents: wish.amountCents,
          p_installment_count: wish.installmentCount,
          p_account_id: wish.accountId,
        }),
      )
      const created = createdWishSchema.parse(data)
      return created === null ? null : { remindOn: created.remindOn }
    },
    async wish(userId, wishId) {
      const data = call(
        'bot_wish',
        await client.rpc('bot_wish', { p_user_id: userId, p_wish_id: wishId }),
      )
      return botWishSchema.nullable().parse(data)
    },
    async wishes(userId) {
      const data = call('bot_wishes', await client.rpc('bot_wishes', { p_user_id: userId }))
      return wishListSchema.parse(data)
    },
    async undoWish(userId, wishId) {
      const data = call(
        'bot_undo_wish',
        await client.rpc('bot_undo_wish', { p_user_id: userId, p_wish_id: wishId }),
      )
      return undoResultSchema.parse(data)
    },
    async decideWish(userId, wishId, status) {
      const data = call(
        'bot_decide_wish',
        await client.rpc('bot_decide_wish', {
          p_user_id: userId,
          p_wish_id: wishId,
          p_status: status,
        }),
      )
      return decidedWishSchema.parse(data)
    },
  }
}
