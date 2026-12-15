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
 *
 * Áudio de voz (fatia 13, aditivo ao ADR 0019): depois do vínculo e do claim,
 * as recusas sem custo vêm primeiro (encaminhado, sem transcrição, duração,
 * consentimento e cota, só conferida); só então o áudio é baixado, a cota é
 * cobrada pela duração medida no arquivo e ele é transcrito. O texto segue o
 * mesmo caminho de uma frase digitada.
 */
import { balancesByAccount } from '../../../packages/core/src/ledger/transaction.ts'
import { transactionInputSchema } from '../../../packages/core/src/ledger/transactionSchema.ts'
import { monthOf, monthRange } from '../../../packages/core/src/ledger/month.ts'
import { monthSummary } from '../../../packages/core/src/dashboard/monthSummary.ts'
import { ruleKeyOf } from '../../../packages/core/src/import/normalize.ts'
import { suggestCategory } from '../../../packages/core/src/import/rules.ts'
import {
  parseEntryPhrase,
  PHRASE_MAX_LENGTH,
  resolveEntryParts,
  type ParsedEntry,
  type PhraseFailure,
} from '../../../packages/core/src/phrase/entryPhrase.ts'
import {
  isLikelyHallucination,
  normalizeSpokenEntry,
} from '../../../packages/core/src/phrase/spoken.ts'
import { redactForAi } from '../../../packages/core/src/assistant/redact.ts'
import {
  AI_TASK_DEFINITIONS,
  entryPartsFromAi,
  type AiTaskDefinition,
} from '../../../packages/core/src/assistant/aiTasks.ts'
import { answerQuestion, questionRange } from '../../../packages/core/src/assistant/answer.ts'
import { renderAnswer } from '../../../packages/core/src/assistant/answerTexts.ts'
import {
  classifyText,
  looksLikeQuestion,
} from '../../../packages/core/src/assistant/classifyText.ts'
import {
  parseQuestion,
  questionFromAi,
  type Question,
} from '../../../packages/core/src/assistant/question.ts'
import { sumCents } from '../../../packages/core/src/money.ts'
import { toLocalDate, type LocalDate } from '../../../packages/core/src/time.ts'
import { errorResponse, jsonResponse, readJson } from '../_shared/http.ts'
import { DISABLED_LLM, type LlmRouter } from '../_shared/llm/index.ts'
import { sameSecret, usableSecret } from '../_shared/secret.ts'
import { DISABLED_STT, type Transcriber } from '../_shared/stt/index.ts'
import { VOICE_MAX_BYTES, type TelegramApi, type TelegramFiles } from '../_shared/telegramApi.ts'
import { parseBeforeBuying } from '../../../packages/core/src/purchase/phrase.ts'
import { onBeforeBuying, onWishButton, onWishList, type PlannerSession } from './beforeBuying.ts'
import { decodeCallback, decodeWishCallback, type Callback } from './callback.ts'
import { money } from './format.ts'
import {
  balancesText,
  categoryKeyboard,
  entryCard,
  entryKeyboard,
  FOOTERS,
  heardLine,
  monthText,
  phraseFailureText,
  questionFailureText,
  withAiNote,
  reviewCard,
  reviewDoneText,
  reviewEmptyText,
  reviewEndText,
  reviewKeyboard,
  TEXTS,
  undoneText,
  VOICE_MAX_SECONDS,
  VOICE_TEXTS,
  voiceTooLongText,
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
  /** IA de reserva do parser (ADR 0019); sem ela, só o parser local. */
  llm?: LlmRouter
  /** Transcrição de áudio (fatia 13); sem ela, o bot pede para mandar por texto. */
  stt?: Transcriber
  /** Download do áudio pela Bot API (o token fica lá dentro). */
  files?: TelegramFiles | null
}

interface Session {
  store: BotStore
  api: TelegramApi
  llm: LlmRouter
  stt: Transcriber
  files: TelegramFiles | null
  chatId: number
  userId: string
  today: LocalDate
  /** Respostas a um áudio saem como resposta a ele. */
  replyTo?: number
  /** O que foi ouvido (já mascarado): abre cada resposta com "Ouvi: ...". */
  heard?: string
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
    text: s.heard === undefined ? text : `${heardLine(s.heard)}\n${text}`,
    link_preview_options: NO_PREVIEW,
    ...(s.replyTo === undefined
      ? {}
      : { reply_parameters: { message_id: s.replyTo, allow_sending_without_reply: true } }),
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

/** A sessão do "antes de comprar" (ADR 0026) a partir da sessão do bot. */
function plannerOf(s: Session): PlannerSession {
  return {
    store: s.store,
    userId: s.userId,
    today: s.today,
    send: (text, keyboard) => send(s, text, keyboard),
    edit: (messageId, text, keyboard) => edit(s, messageId, text, keyboard),
    newId: () => crypto.randomUUID(),
  }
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

/** Prazo da IA no bot: o Telegram espera a resposta do webhook. */
export const BOT_AI_DEADLINE_MS = 12_000

/** Falhas em que a IA pode ajudar: o parser não achou o valor ou o que foi. */
const AI_CAN_HELP = new Set<PhraseFailure>(['no_amount', 'ambiguous_amount', 'no_description'])

type AiAttempt<T> = { kind: 'ok'; value: T } | { kind: 'off' | 'rate_limited' | 'unavailable' }

/** Consentimento e cota no banco, depois o roteador. Sem provedor, nem pergunta ao banco. */
async function askAi<T>(
  s: Session,
  task: AiTaskDefinition<T>,
  text: string,
): Promise<AiAttempt<T>> {
  if (!s.llm.enabled) return { kind: 'unavailable' }
  const gate = await s.store.aiAllowed(s.userId)
  if (gate !== 'ok') return { kind: gate }
  const result = await s.llm.run(task, text, BOT_AI_DEADLINE_MS)
  return result.ok ? { kind: 'ok', value: result.value } : { kind: 'unavailable' }
}

async function onPhrase(s: Session, text: string) {
  const context = await s.store.context(s.userId)
  const phraseContext = {
    today: s.today,
    accounts: context.accounts,
    categories: context.categories,
    rules: context.rules,
    fallbackAccountId: context.lastAccountId,
  }
  const parsed = parseEntryPhrase(text, phraseContext)
  const accountNames = context.accounts.map((a) => a.name)
  let entry: ParsedEntry
  let byAi = false
  if (parsed.ok) {
    entry = parsed.entry
  } else {
    // Áudio sem nenhum número não vai à IA: quase sempre é ruído ou conversa.
    const noSpokenAmount = s.heard !== undefined && !/\d/.test(text)
    if (!AI_CAN_HELP.has(parsed.reason) || noSpokenAmount) {
      await send(s, phraseFailureText(parsed.reason, accountNames))
      return
    }
    const ai = await askAi(s, AI_TASK_DEFINITIONS.entry, text)
    if (ai.kind !== 'ok') {
      await send(s, withAiNote(phraseFailureText(parsed.reason, accountNames), ai.kind))
      return
    }
    const parts = entryPartsFromAi(ai.value)
    const resolved = parts === null ? null : resolveEntryParts(parts, phraseContext)
    if (resolved === null || !resolved.ok) {
      await send(s, phraseFailureText(resolved?.reason ?? parsed.reason, accountNames))
      return
    }
    entry = resolved.entry
    byAi = true
  }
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
  await send(s, entryCard(view, s.today, footerFor(byAi, s.heard !== undefined)), entryKeyboard(id))
}

function footerFor(byAi: boolean, voice: boolean): string {
  if (voice) return byAi ? FOOTERS.pendingVoiceAi : FOOTERS.pendingVoice
  return byAi ? FOOTERS.pendingAi : FOOTERS.pending
}

/** Lançamento ou pergunta, o mesmo caminho para texto digitado e ouvido. */
async function onFreeText(s: Session, text: string) {
  // "Posso comprar…" e "quero…" têm valor e virariam gasto pendente: são
  // conferidas antes do lançamento (ADR 0026). A primeira leitura, sem as
  // contas, só decide se vale buscar o contexto.
  if (text.length <= PHRASE_MAX_LENGTH && parseBeforeBuying(text, []) !== null) {
    const context = await s.store.context(s.userId)
    const phrase = parseBeforeBuying(text, context.accounts)
    if (phrase !== null) {
      await onBeforeBuying(plannerOf(s), phrase, context)
      return
    }
  }
  // Sem valor e sem cara de pergunta ("almoço inter"): só é pergunta se o
  // parser entender; senão é gasto sem valor, com a dica de lançamento (ADR 0023).
  if (
    classifyText(text) === 'question' &&
    (looksLikeQuestion(text) || parseQuestion(text, s.today) !== null)
  )
    await onQuestion(s, text)
  else await onPhrase(s, text)
}

const isForwarded = (m: TelegramMessage) =>
  m.forward_origin !== undefined ||
  m.forward_from !== undefined ||
  m.forward_from_chat !== undefined ||
  m.forward_date !== undefined

/**
 * Bytes por segundo de voz, com folga: a voz do Telegram (Opus) fica bem
 * abaixo de 64 kbit/s. Serve para não confiar só na duração que o aplicativo
 * declara: um áudio longo declarado como curto é medido pelo tamanho.
 */
const VOICE_BYTES_PER_SECOND = 8000

/**
 * Áudio: do mais barato ao mais caro. Nada é baixado antes de passar por todas
 * as recusas sem custo, e a cota só é cobrada depois que o download deu certo,
 * pela maior entre a duração declarada e a medida. O log diz só a etapa, nunca
 * o texto.
 */
async function onVoice(s: Session, message: TelegramMessage, log: (m: string) => void) {
  s.replyTo = message.message_id
  const refuse = async (why: string, text: string) => {
    log(`voice: recusado (${why})`)
    await send(s, text)
  }
  if (isForwarded(message)) return refuse('encaminhado', VOICE_TEXTS.forwarded)
  const voice = message.voice
  if (voice === undefined) {
    return message.video_note === undefined
      ? refuse('arquivo', VOICE_TEXTS.audioFile)
      : refuse('video', VOICE_TEXTS.videoNote)
  }
  if (!s.stt.enabled || s.files === null) return refuse('sem_stt', VOICE_TEXTS.notConfigured)
  if (voice.duration < 1) return refuse('curto', VOICE_TEXTS.tooShort)
  if (voice.duration > VOICE_MAX_SECONDS || (voice.file_size ?? 0) > VOICE_MAX_BYTES) {
    return refuse('longo', voiceTooLongText(voice.duration))
  }

  const check = await s.store.transcriptionAllowed(s.userId, voice.duration, false)
  if (check === 'off') return refuse('desligado', VOICE_TEXTS.off)
  if (check === 'rate_limited') return refuse('cota', VOICE_TEXTS.rateLimited)

  await s.api.call('sendChatAction', { chat_id: s.chatId, action: 'typing' })
  const audio = await s.files.fetchVoice(voice.file_id)
  if (audio === null) return refuse('download', VOICE_TEXTS.downloadFailed)
  const seconds = Math.max(voice.duration, Math.ceil(audio.byteLength / VOICE_BYTES_PER_SECOND))
  if (seconds > VOICE_MAX_SECONDS) return refuse('longo', voiceTooLongText(seconds))
  const gate = await s.store.transcriptionAllowed(s.userId, seconds, true)
  if (gate === 'off') return refuse('desligado', VOICE_TEXTS.off)
  if (gate === 'rate_limited') return refuse('cota', VOICE_TEXTS.rateLimited)
  const result = await s.stt.transcribe(audio)
  if (!result.ok) return refuse('stt', VOICE_TEXTS.unavailable)
  if (isLikelyHallucination(result.text)) return refuse('ruido', VOICE_TEXTS.silent)

  // CPF, cartão ou telefone falados não viram descrição nem vão à IA.
  const heard = redactForAi(result.text)
  const text = normalizeSpokenEntry(heard)
  if (text.length > PHRASE_MAX_LENGTH) return refuse('comprido', VOICE_TEXTS.tooLongText)
  log('voice: transcrito')
  s.heard = heard
  await onFreeText(s, text)
}

async function onQuestion(s: Session, text: string) {
  // O mesmo teto da frase e da função assistant: texto colado não vai para a IA (regra 5).
  if (text.length > PHRASE_MAX_LENGTH) {
    await send(s, questionFailureText('too_long'))
    return
  }
  let question: Question | null = parseQuestion(text, s.today)
  if (question === null) {
    const ai = await askAi(s, AI_TASK_DEFINITIONS.question, text)
    if (ai.kind !== 'ok') {
      await send(s, questionFailureText(ai.kind))
      return
    }
    question = questionFromAi(ai.value, s.today)
    if (question === null) {
      await send(s, questionFailureText('not_understood'))
      return
    }
  }
  const range = questionRange(question)
  const [context, snapshot, balanceRows] = await Promise.all([
    s.store.context(s.userId),
    s.store.monthSnapshot(s.userId, range.first, range.nextFirst),
    question.intent === 'balance' ? s.store.balanceRows(s.userId) : Promise.resolve([]),
  ])
  const answer = answerQuestion(question, {
    today: s.today,
    categories: context.categories,
    transactions: snapshot.transactions,
    budgets: snapshot.budgets,
    reimbursements: snapshot.reimbursements,
    balances: { accounts: context.accounts, rows: balanceRows },
  })
  const name = categoryNameOf(context)
  await send(
    s,
    renderAnswer(answer, {
      today: s.today,
      money,
      categoryName: (id) => name(id) ?? 'categoria apagada',
    }),
  )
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
    llm: deps.llm ?? DISABLED_LLM,
    stt: deps.stt ?? DISABLED_STT,
    files: deps.files ?? null,
    chatId,
    userId,
    today: toLocalDate(deps.now()),
  }
  try {
    if (
      message.voice !== undefined ||
      message.audio !== undefined ||
      message.video_note !== undefined
    ) {
      await onVoice(s, message, deps.log)
      return
    }
    if (text === undefined || text === '') {
      await send(s, TEXTS.notText)
      return
    }
    const command = commandOf(text)
    switch (command) {
      case null:
        await onFreeText(s, text)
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
      case 'geladeira':
        await onWishList(plannerOf(s))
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
  const wishCb = cb === null ? decodeWishCallback(query.data) : null
  await deps.api.call('answerCallbackQuery', {
    callback_query_id: query.id,
    ...(cb === null && wishCb === null ? { text: TEXTS.staleButton } : {}),
  })
  if (cb === null && wishCb === null) return

  const s: Session = {
    store,
    api: deps.api,
    llm: deps.llm ?? DISABLED_LLM,
    stt: DISABLED_STT,
    files: null,
    chatId,
    userId,
    today: toLocalDate(deps.now()),
  }
  try {
    if (wishCb !== null) await onWishButton(plannerOf(s), message.message_id, wishCb)
    else if (cb !== null) await onEntryButton(s, message.message_id, cb)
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
