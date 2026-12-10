/**
 * Webhook do bot do Telegram (ADR 0003, 0009 e 0018).
 *
 * Quem chama é o Telegram, com o header X-Telegram-Bot-Api-Secret-Token. A
 * pessoa é descoberta pelo chat vinculado (telegram_links), nunca pelo que vem
 * na mensagem. Chat sem vínculo só consegue vincular (/start <token>); o resto
 * é ignorado sem resposta. Cada update age uma vez só (telegram_claim_update).
 *
 * O handler não faz rede: lê e grava pela BotStore e fala com o Telegram pela
 * TelegramApi, as duas injetadas. Responde 200 a todo update válido, mesmo que
 * algo falhe no meio, para o Telegram não reenviar o que já agiu.
 */
import { balancesByAccount } from '../../../packages/core/src/ledger/transaction.ts'
import { transactionInputSchema } from '../../../packages/core/src/ledger/transactionSchema.ts'
import { monthOf, monthRange } from '../../../packages/core/src/ledger/month.ts'
import { monthSummary } from '../../../packages/core/src/dashboard/monthSummary.ts'
import { ruleKeyOf } from '../../../packages/core/src/import/normalize.ts'
import { suggestCategory } from '../../../packages/core/src/import/rules.ts'
import { parseEntryPhrase } from '../../../packages/core/src/phrase/entryPhrase.ts'
import { sumCents } from '../../../packages/core/src/money.ts'
import { toLocalDate, type LocalDate } from '../../../packages/core/src/time.ts'
import { errorResponse, jsonResponse, readJson } from '../_shared/http.ts'
import { sameSecret, usableSecret } from '../_shared/secret.ts'
import type { TelegramApi } from '../_shared/telegramApi.ts'
import { decodeCallback, type Callback } from './callback.ts'
import {
  balancesText,
  categoryKeyboard,
  entryCard,
  entryKeyboard,
  FOOTERS,
  monthText,
  phraseFailureText,
  reviewCard,
  reviewDoneText,
  reviewEmptyText,
  reviewEndText,
  reviewKeyboard,
  TEXTS,
  undoneText,
  type CategoryOption,
  type EntryView,
  type InlineKeyboard,
} from './messages.ts'
import type { BotContext, BotEntry, BotStore } from './store.ts'
import { updateSchema, type TelegramCallbackQuery, type TelegramMessage } from './update.ts'

/** Corpo máximo aceito (o texto de uma mensagem vai até 4096 caracteres). */
export const MAX_UPDATE_BYTES = 65_536

export type { TelegramApi } from '../_shared/telegramApi.ts'

export interface TelegramDeps {
  /** TELEGRAM_WEBHOOK_SECRET; sem ele, nada roda. */
  secret: string | undefined
  /** Abre o acesso ao banco só dentro da requisição. */
  openStore(): BotStore
  api: TelegramApi
  now(): Date
  log(message: string): void
}

interface Session {
  store: BotStore
  api: TelegramApi
  chatId: number
  userId: string
  today: LocalDate
}

const START = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/i

function commandOf(text: string): string | null {
  if (!text.startsWith('/')) return null
  const word = text.split(/\s/, 1)[0] ?? ''
  return word.slice(1).split('@', 1)[0]?.toLowerCase() ?? ''
}

/** Sem prévia de link: o texto pode citar descrição de lançamento com endereço. */
const NO_PREVIEW = { is_disabled: true } as const

function send(s: Session, text: string, keyboard?: InlineKeyboard) {
  return s.api.call('sendMessage', {
    chat_id: s.chatId,
    text,
    link_preview_options: NO_PREVIEW,
    ...(keyboard === undefined ? {} : { reply_markup: keyboard }),
  })
}

function edit(s: Session, messageId: number, text: string, keyboard?: InlineKeyboard) {
  return s.api.call('editMessageText', {
    chat_id: s.chatId,
    message_id: messageId,
    text,
    link_preview_options: NO_PREVIEW,
    ...(keyboard === undefined ? {} : { reply_markup: keyboard }),
  })
}

function editKeyboard(s: Session, messageId: number, keyboard: InlineKeyboard) {
  return s.api.call('editMessageReplyMarkup', {
    chat_id: s.chatId,
    message_id: messageId,
    reply_markup: keyboard,
  })
}

function categoryNameOf(context: BotContext) {
  const byId = new Map(context.categories.map((c) => [c.id, c]))
  return (id: string | null): string | null => {
    if (id === null) return null
    const category = byId.get(id)
    if (category === undefined) return null
    const parent = category.parentId === null ? undefined : byId.get(category.parentId)
    return parent === undefined ? category.name : `${parent.name} › ${category.name}`
  }
}

/** Categorias ativas do tipo do valor: cada mãe seguida das filhas. */
function categoryOptions(context: BotContext, amountCents: number): CategoryOption[] {
  const kind = amountCents < 0 ? 'expense' : 'income'
  const active = context.categories.filter((c) => c.archivedAt === null && c.kind === kind)
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR')
  const options: CategoryOption[] = []
  for (const parent of active.filter((c) => c.parentId === null).sort(byName)) {
    options.push({ id: parent.id, label: parent.name })
    for (const child of active.filter((c) => c.parentId === parent.id).sort(byName)) {
      options.push({ id: child.id, label: `${parent.name} › ${child.name}` })
    }
  }
  return options
}

function viewOf(entry: BotEntry, context: BotContext, categoryId = entry.categoryId): EntryView {
  return {
    description: entry.description,
    amountCents: entry.amountCents,
    occurredOn: entry.occurredOn,
    accountName: entry.accountName,
    categoryName: categoryNameOf(context)(categoryId),
  }
}

function suggestionFor(
  context: BotContext,
  description: string,
  amountCents: number,
): string | null {
  return suggestCategory(
    description,
    amountCents,
    context.rules,
    context.categories.map((c) => ({ id: c.id, kind: c.kind, archivedAt: c.archivedAt })),
  )
}

// ---------------------------------------------------------------------------
// Mensagens de texto
// ---------------------------------------------------------------------------

async function onPhrase(s: Session, text: string) {
  const context = await s.store.context(s.userId)
  const parsed = parseEntryPhrase(text, {
    today: s.today,
    accounts: context.accounts,
    categories: context.categories,
    rules: context.rules,
    fallbackAccountId: context.lastAccountId,
  })
  if (!parsed.ok) {
    await send(
      s,
      phraseFailureText(
        parsed.reason,
        context.accounts.map((a) => a.name),
      ),
    )
    return
  }
  const { entry } = parsed
  const input = transactionInputSchema.safeParse({
    accountId: entry.accountId,
    categoryId: entry.categoryId,
    amountCents: entry.amountCents,
    occurredOn: entry.occurredOn,
    description: entry.description,
  })
  if (!input.success) {
    await send(s, TEXTS.invalidEntry)
    return
  }
  const id = await s.store.createEntry(s.userId, input.data)
  if (id === null) {
    await send(s, TEXTS.accountGone)
    return
  }
  const view: EntryView = {
    description: input.data.description,
    amountCents: input.data.amountCents,
    occurredOn: input.data.occurredOn,
    accountName: context.accounts.find((a) => a.id === input.data.accountId)?.name ?? '',
    categoryName: categoryNameOf(context)(input.data.categoryId),
  }
  await send(s, entryCard(view, s.today, FOOTERS.pending), entryKeyboard(id))
}

async function onBalances(s: Session) {
  const [context, rows] = await Promise.all([
    s.store.context(s.userId),
    s.store.balanceRows(s.userId),
  ])
  const balances = balancesByAccount(context.accounts, rows)
  const lines = context.accounts.map((a) => ({
    name: a.name,
    isCard: a.kind === 'credit_card',
    balanceCents: balances.get(a.id) ?? 0,
  }))
  await send(s, balancesText(lines, sumCents(lines.map((l) => l.balanceCents))))
}

async function onMonth(s: Session) {
  const month = monthOf(s.today)
  const range = monthRange(month)
  const [context, snapshot] = await Promise.all([
    s.store.context(s.userId),
    s.store.monthSnapshot(s.userId, range.first, range.nextFirst),
  ])
  const summary = monthSummary({
    month,
    transactions: snapshot.transactions,
    categories: snapshot.categories,
    budgets: snapshot.budgets,
    reimbursements: snapshot.reimbursements,
  })
  const name = categoryNameOf(context)
  await send(
    s,
    monthText(summary, s.today, (id) => name(id) ?? 'categoria apagada'),
  )
}

/** Manda o cartão do próximo da fila depois de `afterId` (ou o fim da fila). */
async function sendNextReview(s: Session, afterId: string | null, context?: BotContext) {
  const next = await s.store.reviewNext(s.userId, afterId)
  if (next.item === null) {
    await send(
      s,
      afterId === null
        ? reviewEmptyText(next.appOnly)
        : reviewEndText(next.remaining, next.appOnly),
    )
    return
  }
  const ctx = context ?? (await s.store.context(s.userId))
  const item = next.item
  const suggested =
    item.categoryId === null ? suggestionFor(ctx, item.description, item.amountCents) : null
  const categoryId = item.categoryId ?? suggested
  await send(
    s,
    reviewCard(
      {
        description: item.description,
        amountCents: item.amountCents,
        occurredOn: item.occurredOn,
        accountName: item.accountName,
        categoryName: categoryNameOf(ctx)(categoryId),
        remaining: next.remaining,
        suggested: suggested !== null,
      },
      s.today,
    ),
    reviewKeyboard(item.id, suggested),
  )
}

async function onMessage(deps: TelegramDeps, updateId: number, message: TelegramMessage) {
  if (message.chat.type !== 'private') return
  const store = deps.openStore()
  const chatId = message.chat.id
  const text = message.text?.trim()
  const start = text === undefined ? null : START.exec(text)
  const userId = await store.userForChat(chatId)

  if (userId === null) {
    // Sem vínculo, só o link do app faz efeito; o resto fica sem resposta.
    const token = start?.[1]
    if (token === undefined) return
    if (!(await store.claimUpdate(updateId))) return
    const result = await store.linkChat(chatId, token)
    if (result === 'rate_limited') return
    const reply =
      result === 'linked'
        ? TEXTS.welcome
        : result === 'chat_in_use'
          ? TEXTS.chatInUse
          : TEXTS.linkInvalid
    await deps.api.call('sendMessage', {
      chat_id: chatId,
      text: reply,
      link_preview_options: NO_PREVIEW,
    })
    return
  }

  if (!(await store.claimUpdate(updateId))) return
  const s: Session = {
    store,
    api: deps.api,
    chatId,
    userId,
    today: toLocalDate(deps.now()),
  }
  try {
    if (text === undefined || text === '') {
      await send(s, TEXTS.notText)
      return
    }
    const command = commandOf(text)
    switch (command) {
      case null:
        await onPhrase(s, text)
        return
      case 'start':
        await send(s, start?.[1] === undefined ? TEXTS.help : TEXTS.alreadyLinked)
        return
      case 'ajuda':
      case 'help':
        await send(s, TEXTS.help)
        return
      case 'saldo':
        await onBalances(s)
        return
      case 'mes':
      case 'mês':
        await onMonth(s)
        return
      case 'revisar':
        await sendNextReview(s, null)
        return
      case 'sair':
        await store.unlinkChat(chatId)
        await send(s, TEXTS.unlinked)
        return
      default:
        await send(s, TEXTS.unknownCommand)
    }
  } catch (error) {
    await send(s, TEXTS.error)
    throw error
  }
}

// ---------------------------------------------------------------------------
// Botões
// ---------------------------------------------------------------------------

async function onEntryButton(s: Session, messageId: number, cb: Callback) {
  const [context, entry] = await Promise.all([
    s.store.context(s.userId),
    s.store.entry(s.userId, cb.transactionId),
  ])
  if (entry === null) {
    await edit(s, messageId, TEXTS.entryMissing)
    return
  }

  switch (cb.action) {
    case 'c':
    case 'k': {
      const result = await s.store.confirmEntry(
        s.userId,
        entry.id,
        cb.categoryId,
        ruleKeyOf(entry.description),
      )
      if (result === 'missing') {
        await edit(s, messageId, TEXTS.entryMissing)
        return
      }
      if (result === 'invalid_category') {
        await editKeyboard(
          s,
          messageId,
          categoryKeyboard(cb.mode, entry.id, categoryOptions(context, entry.amountCents)),
        )
        return
      }
      const categoryId =
        result === 'confirmed' ? (cb.categoryId ?? entry.categoryId) : entry.categoryId
      const view = viewOf(entry, context, categoryId)
      if (cb.mode === 'r') {
        // Já confirmado (toque duplo, ou pelo app): o cartão diz isso, e o
        // próximo da fila não sai de novo.
        await edit(s, messageId, reviewDoneText(view, true))
        if (result === 'confirmed') await sendNextReview(s, entry.id, context)
        return
      }
      await edit(
        s,
        messageId,
        entryCard(view, s.today, result === 'confirmed' ? FOOTERS.confirmed : FOOTERS.already),
      )
      return
    }

    case 'e': {
      if (entry.status !== 'pending_review') {
        await edit(s, messageId, entryCard(viewOf(entry, context), s.today, FOOTERS.already))
        return
      }
      await editKeyboard(
        s,
        messageId,
        categoryKeyboard(cb.mode, entry.id, categoryOptions(context, entry.amountCents)),
      )
      return
    }

    case 'b': {
      if (entry.status !== 'pending_review') {
        await edit(s, messageId, entryCard(viewOf(entry, context), s.today, FOOTERS.already))
        return
      }
      const suggested =
        entry.categoryId === null
          ? suggestionFor(context, entry.description, entry.amountCents)
          : null
      await editKeyboard(
        s,
        messageId,
        cb.mode === 'r' ? reviewKeyboard(entry.id, suggested) : entryKeyboard(entry.id),
      )
      return
    }

    case 'u': {
      const result = await s.store.undoEntry(s.userId, entry.id)
      await edit(
        s,
        messageId,
        result === 'deleted'
          ? undoneText(viewOf(entry, context))
          : entryCard(viewOf(entry, context), s.today, FOOTERS.already),
      )
      return
    }

    case 's': {
      if (entry.status !== 'pending_review') {
        await edit(s, messageId, reviewDoneText(viewOf(entry, context), true))
        return
      }
      // Pular não muda nada no banco. No toque duplo, o Telegram recusa a
      // segunda edição (mesmo texto, "message is not modified"), e é isso que
      // impede o próximo cartão de sair duas vezes.
      if (await edit(s, messageId, reviewDoneText(viewOf(entry, context), false))) {
        await sendNextReview(s, entry.id, context)
      }
      return
    }
  }
}

async function onCallback(deps: TelegramDeps, updateId: number, query: TelegramCallbackQuery) {
  const message = query.message
  if (message === undefined || message.chat.type !== 'private') return
  const store = deps.openStore()
  const chatId = message.chat.id
  const userId = await store.userForChat(chatId)
  if (userId === null) return
  if (!(await store.claimUpdate(updateId))) return

  // Responde o toque já (some o "carregando" do botão); o resultado vem na edição.
  const cb = decodeCallback(query.data)
  await deps.api.call('answerCallbackQuery', {
    callback_query_id: query.id,
    ...(cb === null ? { text: TEXTS.staleButton } : {}),
  })
  if (cb === null) return

  const s: Session = {
    store,
    api: deps.api,
    chatId,
    userId,
    today: toLocalDate(deps.now()),
  }
  try {
    await onEntryButton(s, message.message_id, cb)
  } catch (error) {
    await send(s, TEXTS.error)
    throw error
  }
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

export function createTelegramHandler(deps: TelegramDeps) {
  // Servidor para servidor: sem CORS.
  const noCors = new Headers()
  const ok = () => jsonResponse(200, { ok: true }, noCors)

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return errorResponse('method_not_allowed', noCors)

    const expected = deps.secret
    if (!usableSecret(expected)) {
      deps.log('telegram: TELEGRAM_WEBHOOK_SECRET ausente')
      return errorResponse('internal', noCors)
    }
    const given = req.headers.get('x-telegram-bot-api-secret-token')
    if (given === null || !(await sameSecret(given, expected))) {
      return errorResponse('unauthorized', noCors)
    }

    const parsed = updateSchema.safeParse(await readJson(req, MAX_UPDATE_BYTES))
    if (!parsed.success) {
      deps.log('telegram: update fora do formato, ignorado')
      return ok()
    }
    const update = parsed.data
    try {
      if (update.message !== undefined) {
        await onMessage(deps, update.update_id, update.message)
      } else if (update.callback_query !== undefined) {
        await onCallback(deps, update.update_id, update.callback_query)
      }
    } catch {
      deps.log(`telegram: falha ao tratar ${update.message === undefined ? 'botão' : 'mensagem'}`)
    }
    return ok()
  }
}
