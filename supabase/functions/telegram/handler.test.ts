import type { MonitorSnapshot } from '../../../packages/core/src/monitors/snapshot.ts'
import { assertEquals, errorCode } from '../_shared/testing.ts'
import { decodeCallback, encodeCallback, shortId as shortIdOf } from './callback.ts'
import { createTelegramHandler, type TelegramDeps } from './handler.ts'
import { FOOTERS, VOICE_TEXTS, type InlineKeyboard } from './messages.ts'
import type {
  AiGate,
  BotCard,
  BotContext,
  BotEntry,
  BotStore,
  BotWish,
  LinkResult,
  NewEntry,
  NewWish,
} from './store.ts'
import type { WishDecision } from '../../../packages/core/src/purchase/wishes.ts'
import { createLlmRouter } from '../_shared/llm/router.ts'
import type { Transcriber } from '../_shared/stt/index.ts'
import type { TelegramFiles } from '../_shared/telegramApi.ts'

const SECRET = 'segredo-do-webhook-de-teste'
const ANA = '0b8f3d6e-2c1a-4f5e-9d7b-1a2b3c4d5e6f'
const BIA = '1c9f4e7f-3d2b-4a6f-8e8c-2b3c4d5e6f70'
const ANA_CHAT = 1001
const BIA_CHAT = 2002
const STRANGER_CHAT = 3003
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv'

const INTER = '2d0a5f80-4e3c-4b70-9f9d-3c4d5e6f7081'
const CARD = '2d0a5f80-4e3c-4b70-9f9d-3c4d5e6f7082'
const ALIMENTACAO = '3e1b6091-5f4d-4c81-8a0e-4d5e6f708191'
const MERCADO = '3e1b6091-5f4d-4c81-8a0e-4d5e6f708192'
const TRANSPORTE = '3e1b6091-5f4d-4c81-8a0e-4d5e6f708193'
const SALARIO = '3e1b6091-5f4d-4c81-8a0e-4d5e6f708194'

/** 08/12/2026, 15h em Belém. */
const NOW = new Date('2026-12-08T18:00:00Z')

interface Row {
  id: string
  userId: string
  accountId: string
  categoryId: string | null
  amountCents: number
  occurredOn: string
  description: string
  status: 'pending_review' | 'confirmed'
  source: string
}

function context(): BotContext {
  return {
    accounts: [
      { id: INTER, name: 'Inter', kind: 'checking', openingBalanceCents: 100000 },
      { id: CARD, name: 'Cartão Inter', kind: 'credit_card', openingBalanceCents: 0 },
    ],
    categories: [
      { id: ALIMENTACAO, name: 'Alimentação', kind: 'expense', parentId: null, archivedAt: null },
      { id: MERCADO, name: 'Mercado', kind: 'expense', parentId: null, archivedAt: null },
      { id: TRANSPORTE, name: 'Transporte', kind: 'expense', parentId: null, archivedAt: null },
      { id: SALARIO, name: 'Salário', kind: 'income', parentId: null, archivedAt: null },
    ],
    rules: [
      { pattern: 'uber', categoryId: TRANSPORTE, hits: 2, updatedAt: '2026-11-01T00:00:00Z' },
    ],
    lastAccountId: null,
  }
}

/** Store em memória com as mesmas regras das RPCs (filtro por pessoa e estado). */
class FakeStore implements BotStore {
  links = new Map<number, string>([
    [ANA_CHAT, ANA],
    [BIA_CHAT, BIA],
  ])
  tokens = new Map<string, string>()
  updates = new Set<number>()
  rows: Row[] = []
  lastAccount = new Map<string, string>()
  learned: { userId: string; pattern: string | null; categoryId: string | null }[] = []
  /** Quantos pendentes o banco diria que só o app resolve. */
  appOnly = 0
  seq = 0
  /** IA por pessoa (sem entrada = desligada) e quantas vezes o bot perguntou. */
  aiGate = new Map<string, AiGate>()
  aiAsks = 0

  aiAllowed(userId: string): Promise<AiGate> {
    this.aiAsks += 1
    return Promise.resolve(this.aiGate.get(userId) ?? 'off')
  }

  /** Transcrição por pessoa (sem entrada = desligada) e os segundos pedidos. */
  sttGate = new Map<string, AiGate>()
  /** Segundos cobrados (só os pedidos com cobrança) e quantas conferências. */
  sttAsks: number[] = []
  sttChecks = 0

  transcriptionAllowed(userId: string, seconds: number, charge: boolean): Promise<AiGate> {
    if (charge) this.sttAsks.push(seconds)
    else this.sttChecks += 1
    return Promise.resolve(this.sttGate.get(userId) ?? 'off')
  }

  claimUpdate(updateId: number) {
    if (this.updates.has(updateId)) return Promise.resolve(false)
    this.updates.add(updateId)
    return Promise.resolve(true)
  }
  userForChat(chatId: number) {
    return Promise.resolve(this.links.get(chatId) ?? null)
  }
  linkChat(chatId: number, token: string): Promise<LinkResult> {
    if (this.links.has(chatId)) return Promise.resolve('chat_in_use')
    const userId = this.tokens.get(token)
    if (userId === undefined) return Promise.resolve('invalid')
    this.tokens.delete(token)
    this.links.set(chatId, userId)
    return Promise.resolve('linked')
  }
  unlinkChat(chatId: number) {
    return Promise.resolve(this.links.delete(chatId))
  }
  context(userId: string) {
    return Promise.resolve({ ...context(), lastAccountId: this.lastAccount.get(userId) ?? null })
  }
  balanceRows(userId: string) {
    return Promise.resolve(
      this.rows
        .filter((r) => r.userId === userId)
        .map((r) => ({ accountId: r.accountId, amountCents: r.amountCents })),
    )
  }
  monthSnapshot(userId: string, from: string, until: string): Promise<MonitorSnapshot> {
    return Promise.resolve({
      firstActivity: null,
      categories: context().categories.map((c) => ({
        id: c.id,
        kind: c.kind,
        parentId: c.parentId,
      })),
      transactions: this.rows
        .filter((r) => r.userId === userId && r.occurredOn >= from && r.occurredOn < until)
        .map((r) => ({
          id: r.id,
          accountId: r.accountId,
          categoryId: r.categoryId,
          amountCents: r.amountCents,
          occurredOn: r.occurredOn,
          transferId: null,
          installmentGroupId: null,
          description: r.description,
        })),
      budgets: [{ categoryId: MERCADO, month: '2026-12', plannedCents: 50000 }],
      reimbursements: [],
      rules: [],
      wishes: [],
      cardAccountIds: [],
      recurringSeries: [],
      customRules: [],
    })
  }

  /** Cartões do "Cabe no bolso?" e desejos da geladeira, por pessoa. */
  cards: BotCard[] = [
    {
      id: CARD,
      name: 'Cartão Inter',
      closingDay: 3,
      dueDay: 10,
      limitCents: 500000,
      openingBalanceCents: 0,
      entries: [],
    },
  ]
  wishRows: (BotWish & { userId: string })[] = []

  cardSnapshot(userId: string): Promise<BotCard[]> {
    return Promise.resolve(userId === ANA ? this.cards : [])
  }
  createWish(userId: string, wish: NewWish) {
    if (wish.accountId !== null && ![INTER, CARD].includes(wish.accountId)) {
      return Promise.resolve(null)
    }
    this.wishRows.push({
      ...wish,
      userId,
      status: 'waiting',
      remindOn: '2026-12-15',
      decidedOn: null,
    })
    return Promise.resolve({ remindOn: '2026-12-15' })
  }
  wish(userId: string, wishId: string) {
    const row = this.wishRows.find((w) => w.id === wishId && w.userId === userId)
    return Promise.resolve(row ?? null)
  }
  wishes(userId: string) {
    return Promise.resolve(this.wishRows.filter((w) => w.userId === userId))
  }
  undoWish(userId: string, wishId: string) {
    const index = this.wishRows.findIndex(
      (w) => w.id === wishId && w.userId === userId && w.status === 'waiting',
    )
    if (index < 0) return Promise.resolve('missing' as const)
    this.wishRows.splice(index, 1)
    return Promise.resolve('deleted' as const)
  }
  decideWish(userId: string, wishId: string, status: WishDecision) {
    const row = this.wishRows.find((w) => w.id === wishId && w.userId === userId)
    if (row === undefined) return Promise.resolve(null)
    const open = row.status === 'waiting' || row.status === 'still_want'
    const changed = open && row.status !== status
    if (changed) {
      row.status = status
      row.decidedOn = status === 'still_want' ? null : '2026-12-08'
    }
    return Promise.resolve({ changed, ...row })
  }
  entry(userId: string, transactionId: string): Promise<BotEntry | null> {
    const row = this.rows.find((r) => r.id === transactionId && r.userId === userId)
    if (row === undefined) return Promise.resolve(null)
    return Promise.resolve({
      id: row.id,
      description: row.description,
      amountCents: row.amountCents,
      occurredOn: row.occurredOn,
      categoryId: row.categoryId,
      accountName: row.accountId === INTER ? 'Inter' : 'Cartão Inter',
      status: row.status,
      source: row.source,
    })
  }
  reviewNext(userId: string, afterId: string | null) {
    const pending = this.rows
      .filter((r) => r.userId === userId && r.status === 'pending_review')
      .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id))
    const after = this.rows.find((r) => r.id === afterId && r.userId === userId)
    const next = pending.find(
      (r) =>
        after === undefined ||
        r.occurredOn > after.occurredOn ||
        (r.occurredOn === after.occurredOn && r.id > after.id),
    )
    return Promise.resolve({
      remaining: pending.length,
      appOnly: this.appOnly,
      item:
        next === undefined
          ? null
          : {
              id: next.id,
              description: next.description,
              amountCents: next.amountCents,
              occurredOn: next.occurredOn,
              categoryId: next.categoryId,
              accountName: 'Inter',
            },
    })
  }
  createEntry(userId: string, entry: NewEntry) {
    if (![INTER, CARD].includes(entry.accountId)) return Promise.resolve(null)
    this.seq += 1
    const id = `9a000000-0000-4000-8000-${String(this.seq).padStart(12, '0')}`
    this.rows.push({ id, userId, ...entry, status: 'pending_review', source: 'telegram' })
    this.lastAccount.set(userId, entry.accountId)
    return Promise.resolve(id)
  }
  confirmEntry(
    userId: string,
    transactionId: string,
    categoryId: string | null,
    pattern: string | null,
  ) {
    const row = this.rows.find((r) => r.id === transactionId && r.userId === userId)
    if (row === undefined) return Promise.resolve('missing' as const)
    if (row.status !== 'pending_review') return Promise.resolve('already' as const)
    row.status = 'confirmed'
    row.categoryId = categoryId ?? row.categoryId
    this.learned.push({ userId, pattern, categoryId: row.categoryId })
    return Promise.resolve('confirmed' as const)
  }
  undoEntry(userId: string, transactionId: string) {
    const index = this.rows.findIndex(
      (r) =>
        r.id === transactionId &&
        r.userId === userId &&
        r.source === 'telegram' &&
        r.status === 'pending_review',
    )
    if (index < 0) return Promise.resolve('missing' as const)
    this.rows.splice(index, 1)
    return Promise.resolve('deleted' as const)
  }
}

interface Call {
  method: string
  params: Record<string, unknown>
}

function setup(overrides: Partial<TelegramDeps> = {}) {
  const store = new FakeStore()
  const calls: Call[] = []
  const logs: string[] = []
  const edited = new Map<number, string>()
  const deps: TelegramDeps = {
    secret: SECRET,
    openStore: () => store,
    api: {
      call: (method, params) => {
        calls.push({ method, params })
        // Como o Telegram: editar para o mesmo texto falha ("message is not modified").
        if (method === 'editMessageText') {
          const id = Number(params.message_id)
          const text = String(params.text)
          if (edited.get(id) === text) return Promise.resolve(false)
          edited.set(id, text)
        }
        return Promise.resolve(true)
      },
    },
    now: () => NOW,
    log: (message) => logs.push(message),
    ...overrides,
  }
  return { handler: createTelegramHandler(deps), store, calls, logs }
}

let updateSeq = 0
function hook(body: unknown, secret: string | null = SECRET, method = 'POST'): Request {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (secret !== null) headers.set('X-Telegram-Bot-Api-Secret-Token', secret)
  return new Request('http://localhost/telegram', {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body) : null,
  })
}

function textUpdate(chatId: number, text: string, updateId = ++updateSeq, type = 'private') {
  return {
    update_id: updateId,
    message: { message_id: 50 + updateId, chat: { id: chatId, type }, text },
  }
}

function buttonUpdate(chatId: number, data: string, updateId = ++updateSeq) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb-${String(updateId)}`,
      data,
      message: { message_id: 77, chat: { id: chatId, type: 'private' } },
    },
  }
}

const textOf = (call: Call | undefined) => String(call?.params.text ?? '')
const keyboardOf = (call: Call | undefined) =>
  call?.params.reply_markup as InlineKeyboard | undefined
const sent = (calls: Call[]) => calls.filter((c) => c.method === 'sendMessage')

function buttonData(call: Call | undefined, label: string): string {
  const button = keyboardOf(call)
    ?.inline_keyboard.flat()
    .find((b) => b.text === label)
  if (button === undefined) throw new Error(`botão ${label} não encontrado`)
  return button.callback_data
}

function emojiCount(text: string): number {
  return [...text.matchAll(/\p{Extended_Pictographic}/gu)].length
}

// ---------------------------------------------------------------------------

Deno.test('sem o segredo certo, recusa sem tocar no banco', async () => {
  const { handler, store, calls } = setup()
  assertEquals(
    await errorCode(await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter'), null))),
    'unauthorized',
  )
  assertEquals(
    await errorCode(await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter'), `${SECRET}x`))),
    'unauthorized',
  )
  assertEquals(await errorCode(await handler(hook({}, SECRET, 'GET'))), 'method_not_allowed')
  assertEquals(store.rows.length, 0)
  assertEquals(calls.length, 0)
})

Deno.test('sem TELEGRAM_WEBHOOK_SECRET (ou curto), falha fechada', async () => {
  for (const secret of [undefined, 'curto']) {
    const { handler, store } = setup({ secret })
    const res = await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter'), secret ?? ''))
    assertEquals(await errorCode(res), 'internal')
    assertEquals(store.rows.length, 0)
  }
})

Deno.test('update fora do formato ou de grupo é ignorado com 200', async () => {
  const { handler, store, calls } = setup()
  for (const body of [
    { quebrado: true },
    textUpdate(ANA_CHAT, 'almoço 32 inter', ++updateSeq, 'group'),
  ]) {
    const res = await handler(hook(body))
    assertEquals(res.status, 200)
  }
  assertEquals(store.rows.length, 0)
  assertEquals(calls.length, 0)
})

Deno.test('chat sem vínculo é ignorado sem resposta, a não ser o link do app', async () => {
  const { handler, store, calls } = setup()
  for (const text of ['almoço 32 inter', '/saldo', '/start', '/ajuda']) {
    await handler(hook(textUpdate(STRANGER_CHAT, text)))
  }
  assertEquals(calls.length, 0)
  assertEquals(store.updates.size, 0)

  await handler(hook(textUpdate(STRANGER_CHAT, `/start ${TOKEN}`)))
  assertEquals(textOf(calls[0]).startsWith('Esse link venceu'), true)

  store.tokens.set(TOKEN, ANA)
  store.links.delete(ANA_CHAT)
  await handler(hook(textUpdate(STRANGER_CHAT, `/start ${TOKEN}`)))
  assertEquals(textOf(calls[1]).startsWith('Pronto, vinculado!'), true)
  assertEquals(store.links.get(STRANGER_CHAT), ANA)
})

Deno.test('frase vira lançamento pendente com cartão de três botões', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'uber 18,50 cartão inter')))
  assertEquals(store.rows.length, 1)
  assertEquals(store.rows[0], {
    id: store.rows[0]?.id ?? '',
    userId: ANA,
    accountId: CARD,
    categoryId: TRANSPORTE,
    amountCents: -1850,
    occurredOn: '2026-12-08',
    description: 'Uber',
    status: 'pending_review',
    source: 'telegram',
  })
  const card = sent(calls)[0]
  assertEquals(
    textOf(card),
    'Gasto de R$ 18,50: Uber\nConta: Cartão Inter · hoje\nCategoria: Transporte\nConfere e toca em Confirmar.',
  )
  assertEquals(
    keyboardOf(card)?.inline_keyboard.map((row) => row.map((b) => b.text)),
    [['Confirmar'], ['Editar categoria', 'Desfazer']],
  )
  for (const button of keyboardOf(card)?.inline_keyboard.flat() ?? []) {
    assertEquals(button.callback_data.includes('18'), false, 'callback sem valor')
    assertEquals(
      button.callback_data.toLowerCase().includes('uber'),
      false,
      'callback sem descrição',
    )
  }
})

Deno.test('o mesmo update reenviado não lança de novo', async () => {
  const { handler, store, calls } = setup()
  const update = textUpdate(ANA_CHAT, 'almoço 32 inter')
  await handler(hook(update))
  await handler(hook(update))
  assertEquals(store.rows.length, 1)
  assertEquals(sent(calls).length, 1)
})

Deno.test('sem conta na frase usa a última; sem nenhuma, pergunta qual', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'padaria 12')))
  assertEquals(
    textOf(sent(calls)[0]),
    'Em qual conta? Manda de novo com o nome dela. Suas contas: Inter e Cartão Inter.',
  )
  assertEquals(store.rows.length, 0)

  await handler(hook(textUpdate(ANA_CHAT, 'padaria 12 inter')))
  await handler(hook(textUpdate(ANA_CHAT, 'café 6')))
  assertEquals(
    store.rows.map((r) => r.accountId),
    [INTER, INTER],
  )
})

Deno.test('Confirmar confirma, aprende a regra e edita a própria mensagem', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter')))
  const confirm = buttonData(sent(calls)[0], 'Confirmar')
  await handler(hook(buttonUpdate(ANA_CHAT, confirm)))

  assertEquals(store.rows[0]?.status, 'confirmed')
  assertEquals(store.learned, [{ userId: ANA, pattern: 'almoco', categoryId: null }])
  assertEquals(
    calls.some((c) => c.method === 'answerCallbackQuery'),
    true,
  )
  const edited = calls.find((c) => c.method === 'editMessageText')
  assertEquals(edited?.params.message_id, 77)
  assertEquals(textOf(edited).endsWith('Confirmado ✅'), true)
  assertEquals(edited?.params.reply_markup, undefined)

  // Toque duplo: nada muda, a mensagem diz que já estava confirmado.
  await handler(hook(buttonUpdate(ANA_CHAT, confirm)))
  const again = calls.filter((c) => c.method === 'editMessageText').at(-1)
  assertEquals(textOf(again).endsWith('Esse já estava confirmado.'), true)
  assertEquals(store.learned.length, 1)
})

Deno.test('Editar categoria mostra as categorias do tipo e confirma com a escolhida', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'feira 45 inter')))
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(sent(calls)[0], 'Editar categoria'))))
  const picker = calls.find((c) => c.method === 'editMessageReplyMarkup')
  assertEquals(
    keyboardOf(picker)?.inline_keyboard.map((row) => row.map((b) => b.text)),
    [['Alimentação', 'Mercado'], ['Transporte'], ['Voltar']],
  )
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(picker, 'Mercado'))))
  assertEquals(store.rows[0]?.status, 'confirmed')
  assertEquals(store.rows[0]?.categoryId, MERCADO)
  assertEquals(store.learned.at(-1), { userId: ANA, pattern: 'feira', categoryId: MERCADO })
  const edited = calls.filter((c) => c.method === 'editMessageText').at(-1)
  assertEquals(textOf(edited).includes('Categoria: Mercado'), true)
})

Deno.test('Desfazer apaga o pendente do bot e diz o que foi desfeito', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter')))
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(sent(calls)[0], 'Desfazer'))))
  assertEquals(store.rows.length, 0)
  const edited = calls.find((c) => c.method === 'editMessageText')
  assertEquals(textOf(edited), 'Desfeito: Almoço de R$ 32,00 não foi lançado.')
})

Deno.test('botão com lançamento de outra pessoa não acha nada', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter')))
  const anaConfirm = buttonData(sent(calls)[0], 'Confirmar')
  const anaUndo = buttonData(sent(calls)[0], 'Desfazer')
  await handler(hook(buttonUpdate(BIA_CHAT, anaConfirm)))
  await handler(hook(buttonUpdate(BIA_CHAT, anaUndo)))
  assertEquals(store.rows[0]?.status, 'pending_review')
  assertEquals(store.rows.length, 1)
  const edits = calls.filter((c) => c.method === 'editMessageText')
  assertEquals(edits.map(textOf), [
    'Esse lançamento não existe mais. Nada a fazer aqui.',
    'Esse lançamento não existe mais. Nada a fazer aqui.',
  ])
})

Deno.test(
  'botão de chat sem vínculo é ignorado; callback quebrado só responde o toque',
  async () => {
    const { handler, store, calls } = setup()
    await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter')))
    const confirm = buttonData(sent(calls)[0], 'Confirmar')
    const before = calls.length
    await handler(hook(buttonUpdate(STRANGER_CHAT, confirm)))
    assertEquals(calls.length, before)

    await handler(hook(buttonUpdate(ANA_CHAT, 'pc:lixo')))
    assertEquals(calls.at(-1)?.method, 'answerCallbackQuery')
    assertEquals(store.rows[0]?.status, 'pending_review')
  },
)

Deno.test('/revisar mostra um por vez, com a sugestão das regras, até zerar', async () => {
  const { handler, store, calls } = setup()
  store.rows.push(
    {
      id: 'aa000000-0000-4000-8000-000000000001',
      userId: ANA,
      accountId: INTER,
      categoryId: null,
      amountCents: -2500,
      occurredOn: '2026-12-02',
      description: 'UBER *TRIP',
      status: 'pending_review',
      source: 'import',
    },
    {
      id: 'aa000000-0000-4000-8000-000000000002',
      userId: ANA,
      accountId: INTER,
      categoryId: null,
      amountCents: -9000,
      occurredOn: '2026-12-03',
      description: 'Loja X',
      status: 'pending_review',
      source: 'import',
    },
  )
  await handler(hook(textUpdate(ANA_CHAT, '/revisar')))
  const first = sent(calls)[0]
  assertEquals(
    textOf(first),
    'Revisão · 2 na fila\nGasto de R$ 25,00: UBER *TRIP\nConta: Inter · 02/12\nCategoria: Transporte (sugestão)',
  )
  // Confirmar com a sugestão, e o próximo chega sozinho.
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(first, 'Confirmar'))))
  assertEquals(store.rows[0]?.categoryId, TRANSPORTE)
  assertEquals(store.rows[0]?.status, 'confirmed')
  const second = sent(calls)[1]
  assertEquals(textOf(second).startsWith('Revisão · 1 na fila\nGasto de R$ 90,00: Loja X'), true)

  // Toque duplo em Confirmar: o próximo não sai de novo.
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(first, 'Confirmar'))))
  assertEquals(sent(calls).length, 2)

  // Pular o último: fim da fila, com 1 pulado; o toque duplo não repete.
  store.appOnly = 1
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(second, 'Pular'))))
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(second, 'Pular'))))
  assertEquals(sent(calls).length, 3)
  assertEquals(
    textOf(sent(calls)[2]),
    'Fim da fila por agora. Ficou 1 que você pulou: manda /revisar para ver de novo. 1 pede o app (pagamento de fatura ou possível duplicado): confere em Revisão.',
  )

  // Desfazer não existe na revisão: lançamento importado não some pelo bot.
  const forged = encodeCallback({
    mode: 'p',
    action: 'u',
    transactionId: 'aa000000-0000-4000-8000-000000000002',
    categoryId: null,
  })
  await handler(hook(buttonUpdate(ANA_CHAT, forged)))
  assertEquals(store.rows.length, 2)
  assertEquals(decodeCallback(buttonData(second, 'Pular'))?.mode, 'r')
})

Deno.test('/revisar com a fila vazia', async () => {
  const { handler, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, '/revisar')))
  assertEquals(textOf(sent(calls)[0]), 'Nada na fila de revisão. Tudo em dia 🎉')
})

Deno.test('/revisar só com pagamento de fatura ou duplicado manda para o app', async () => {
  const { handler, store, calls } = setup()
  store.appOnly = 2
  await handler(hook(textUpdate(ANA_CHAT, '/revisar')))
  assertEquals(
    textOf(sent(calls)[0]),
    'Nada para revisar por aqui. 2 pedem o app (pagamento de fatura ou possível duplicado): confere em Revisão.',
  )
})

Deno.test('/saldo soma pelo core e mostra o cartão como valor em aberto', async () => {
  const { handler, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter')))
  await handler(hook(textUpdate(ANA_CHAT, 'tênis 450 cartão inter')))
  await handler(hook(textUpdate(ANA_CHAT, '/saldo')))
  assertEquals(
    textOf(sent(calls).at(-1)),
    'Saldos de agora\nInter: R$ 968,00\nCartão Inter: R$ 450,00 em aberto no cartão\nTotal: R$ 518,00',
  )
})

Deno.test('/mes resume o mês com tetos e o que falta categorizar', async () => {
  const { handler, store, calls } = setup()
  store.rows.push(
    {
      id: 'bb000000-0000-4000-8000-000000000001',
      userId: ANA,
      accountId: INTER,
      categoryId: MERCADO,
      amountCents: -45000,
      occurredOn: '2026-12-03',
      description: 'Mercado',
      status: 'confirmed',
      source: 'manual',
    },
    {
      id: 'bb000000-0000-4000-8000-000000000002',
      userId: ANA,
      accountId: INTER,
      categoryId: SALARIO,
      amountCents: 500000,
      occurredOn: '2026-12-05',
      description: 'Salário',
      status: 'confirmed',
      source: 'manual',
    },
    {
      id: 'bb000000-0000-4000-8000-000000000003',
      userId: ANA,
      accountId: INTER,
      categoryId: null,
      amountCents: -7000,
      occurredOn: '2026-12-06',
      description: 'Loja',
      status: 'pending_review',
      source: 'import',
    },
    {
      id: 'bb000000-0000-4000-8000-000000000004',
      userId: ANA,
      accountId: INTER,
      categoryId: MERCADO,
      amountCents: -99900,
      occurredOn: '2026-11-28',
      description: 'Mês passado',
      status: 'confirmed',
      source: 'manual',
    },
  )
  await handler(hook(textUpdate(ANA_CHAT, '/mes')))
  assertEquals(
    textOf(sent(calls)[0]),
    [
      'Dezembro até o dia 8',
      'Gastos: R$ 520,00',
      'Receitas: R$ 5.000,00',
      'Resultado: +R$ 4.480,00',
      'Onde mais foi: Mercado R$ 450,00',
      'Sem categoria: R$ 70,00. Manda /revisar para organizar.',
      'Teto de Mercado em 90%: R$ 450,00 de R$ 500,00',
    ].join('\n'),
  )
})

Deno.test('/sair desvincula, e o chat volta a ser ignorado', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, '/sair')))
  assertEquals(store.links.has(ANA_CHAT), false)
  assertEquals(textOf(sent(calls)[0]).startsWith('Desvinculado.'), true)
  await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter')))
  assertEquals(sent(calls).length, 1)
  assertEquals(store.rows.length, 0)
})

Deno.test(
  'frase que o parser não entende ganha um exemplo; comando desconhecido, a ajuda',
  async () => {
    const { handler, calls } = setup()
    // Sem valor e sem cara de pergunta: segue como gasto sem valor (ADR 0023).
    await handler(hook(textUpdate(ANA_CHAT, 'oi tudo bem')))
    await handler(hook(textUpdate(ANA_CHAT, '/xyz')))
    await handler(hook(textUpdate(ANA_CHAT, 'tv 3000 10x inter')))
    assertEquals(sent(calls).map(textOf), [
      'Não achei o valor 🤔 Tenta assim: almoço 32 inter',
      'Não conheço esse comando. Manda /ajuda para ver o que eu sei.',
      'Compra parcelada ainda não dá pelo bot. Lança pelo app, na tela do cartão.',
    ])
  },
)

Deno.test('falha no banco: avisa a pessoa, responde 200 e o log não tem dado', async () => {
  const { handler, store, calls, logs } = setup()
  store.context = () => Promise.reject(new Error('banco fora: Almoço 3200 ' + ANA))
  const res = await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter')))
  assertEquals(res.status, 200)
  assertEquals(textOf(sent(calls)[0]), 'Deu um tropeço aqui. Tenta de novo daqui a pouco.')
  const text = logs.join('\n')
  for (const forbidden of [ANA, 'lmoço', '3200', String(ANA_CHAT)]) {
    assertEquals(text.includes(forbidden), false, `log sem ${forbidden}`)
  }
})

/** Passa por vínculo, comandos, frase e botão: quase toda mensagem do bot. */
async function everyMessage(): Promise<Call[]> {
  const { handler, store, calls } = setup()
  store.tokens.set(TOKEN, ANA)
  store.links.delete(ANA_CHAT)
  await handler(hook(textUpdate(ANA_CHAT, `/start ${TOKEN}`)))
  for (const text of ['/ajuda', 'almoço 32 inter', '/saldo', '/mes', '/revisar', 'nada', '/xyz']) {
    await handler(hook(textUpdate(ANA_CHAT, text)))
  }
  await handler(
    hook(
      buttonUpdate(
        ANA_CHAT,
        buttonData(
          sent(calls).find((c) => keyboardOf(c) !== undefined),
          'Confirmar',
        ),
      ),
    ),
  )
  return calls
}

Deno.test('toda mensagem do bot tem no máximo um emoji', async () => {
  for (const call of await everyMessage()) {
    if (call.params.text === undefined) continue
    assertEquals(emojiCount(textOf(call)) <= 1, true, `um emoji no máximo: ${textOf(call)}`)
  }
})

Deno.test('nenhuma mensagem do bot gera prévia de link', async () => {
  const calls = (await everyMessage()).filter(
    (c) => c.method === 'sendMessage' || c.method === 'editMessageText',
  )
  assertEquals(
    calls.some((c) => c.method === 'editMessageText'),
    true,
  )
  for (const call of calls) {
    assertEquals(call.params.link_preview_options, { is_disabled: true }, textOf(call))
  }
})

// ---------------------------------------------------------------------------
// IA e perguntas (fatia 8, ADR 0019)
// ---------------------------------------------------------------------------

/** IA falsa: responde sempre `reply` e guarda o corpo de cada chamada. */
function fakeLlm(reply: unknown) {
  const bodies: string[] = []
  const fetch = ((_url: string, init?: RequestInit) => {
    bodies.push(String(init?.body))
    return Promise.resolve(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] })),
    )
  }) as typeof globalThis.fetch
  const llm = createLlmRouter({
    providers: [
      {
        name: 'fake',
        baseUrl: 'https://ia.exemplo.test/v1',
        apiKey: 'k',
        model: 'm',
        timeoutMs: 5000,
      },
    ],
    fetch,
    log: () => {},
  })
  return { llm, bodies }
}

const AI_ENTRY = {
  understood: true,
  kind: 'expense',
  amountText: '32',
  description: 'Almoço',
  accountHint: 'inter',
  dateHint: 'ontem',
}

Deno.test('pergunta comum é respondida pelo core, sem IA', async () => {
  const ai = fakeLlm(AI_ENTRY)
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'mercado 120 inter')))
  await handler(hook(textUpdate(ANA_CHAT, 'quanto gastei com mercado esse mês?')))
  assertEquals(
    textOf(sent(calls).at(-1)),
    'Em dezembro, foram R$ 120,00 com Mercado até agora. O detalhe está no painel do mês.',
  )
  assertEquals(ai.bodies.length, 0)
  assertEquals(store.aiAsks, 0)
})

Deno.test('previsão no bot manda para o app, sem IA (ADR 0023)', async () => {
  const ai = fakeLlm(AI_ENTRY)
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'qual a previsão do mês?')))
  assertEquals(textOf(sent(calls).at(-1)), 'Essa eu mostro no app, no painel do mês.')
  assertEquals(ai.bodies.length, 0)
})

Deno.test('frase que o parser não entende vai para a IA, que só recebe a frase', async () => {
  const ai = fakeLlm(AI_ENTRY)
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'paguei trinta e dois no almoço ontem')))
  assertEquals(store.rows.length, 1)
  assertEquals(store.rows[0]?.amountCents, -3200)
  assertEquals(store.rows[0]?.accountId, INTER)
  assertEquals(store.rows[0]?.occurredOn, '2026-12-07')
  assertEquals(store.rows[0]?.categoryId, null)
  assertEquals(
    textOf(sent(calls)[0]).endsWith('Li com a ajuda da IA. Confere e toca em Confirmar.'),
    true,
  )

  // Regra 5: só a frase. Nada de conta, categoria, valor do banco ou id.
  const body = ai.bodies[0] ?? ''
  assertEquals(body.includes('paguei trinta e dois no almoço ontem'), true)
  for (const leak of [
    'Inter',
    'Alimentação',
    'Mercado',
    'Salário',
    '100000',
    ANA,
    INTER,
    MERCADO,
  ]) {
    assertEquals(body.includes(leak), false, `o payload levou ${leak}`)
  }
})

Deno.test('IA desligada: a dica do parser mais onde ligar; nada sai para a IA', async () => {
  const ai = fakeLlm(AI_ENTRY)
  const { handler, store, calls } = setup({ llm: ai.llm })
  await handler(hook(textUpdate(ANA_CHAT, 'paguei trinta e dois no almoço')))
  assertEquals(store.rows.length, 0)
  assertEquals(ai.bodies.length, 0)
  assertEquals(textOf(sent(calls)[0]).includes('Ajustes › IA'), true)
})

Deno.test('IA sem cota no dia: avisa que volta amanhã', async () => {
  const ai = fakeLlm(AI_ENTRY)
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'rate_limited')
  await handler(hook(textUpdate(ANA_CHAT, 'paguei trinta e dois no almoço')))
  assertEquals(ai.bodies.length, 0)
  assertEquals(textOf(sent(calls)[0]).includes('amanhã ela volta'), true)
})

Deno.test('sem provedor configurado, nem pergunta ao banco', async () => {
  const { handler, store, calls } = setup()
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'paguei trinta e dois no almoço')))
  assertEquals(store.aiAsks, 0)
  assertEquals(textOf(sent(calls)[0]), 'Não achei o valor 🤔 Tenta assim: almoço 32 inter')
})

Deno.test('falha que a IA não resolve (data futura) nem chama a IA', async () => {
  const ai = fakeLlm(AI_ENTRY)
  const { handler, store } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'almoço 32 inter 25/12/2026')))
  assertEquals(store.aiAsks, 0)
  assertEquals(ai.bodies.length, 0)
})

Deno.test('IA que inventa conta que não existe não escolhe conta sozinha', async () => {
  const ai = fakeLlm({ ...AI_ENTRY, accountHint: 'bradesco' })
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'paguei trinta e dois no almoço')))
  assertEquals(store.rows.length, 0)
  assertEquals(textOf(sent(calls)[0]).startsWith('Em qual conta?'), true)
})

Deno.test('pergunta que o parser não entende vai para a IA e o core responde', async () => {
  const ai = fakeLlm({
    intent: 'spent_category',
    period: 'this_month',
    month: null,
    categoryHint: 'mercado',
  })
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'mercado 50 inter')))
  await handler(hook(textUpdate(ANA_CHAT, 'e o mercado, como tá?')))
  assertEquals(
    textOf(sent(calls).at(-1)),
    'Em dezembro, foram R$ 50,00 com Mercado até agora. O detalhe está no painel do mês.',
  )
  const body = ai.bodies[0] ?? ''
  assertEquals(body.includes('50'), false, 'a IA não vê valores')
})

Deno.test('pergunta que nem a IA entende devolve um exemplo', async () => {
  const ai = fakeLlm({ intent: 'unknown', period: 'this_month', month: null, categoryHint: null })
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'qual a capital da França?')))
  assertEquals(textOf(sent(calls)[0]).startsWith('Essa eu não entendi.'), true)
})

Deno.test('pergunta longa demais não vai para a IA nem gasta cota', async () => {
  const ai = fakeLlm({ intent: 'unknown', period: 'this_month', month: null, categoryHint: null })
  const { handler, store, calls } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, `${'texto colado '.repeat(30)}?`)))
  assertEquals(textOf(sent(calls)[0]).startsWith('Essa ficou comprida para mim.'), true)
  assertEquals(ai.bodies.length, 0)
  assertEquals(store.aiAsks, 0)
})

Deno.test('/saldo por pergunta soma as contas pelo core', async () => {
  const { handler, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'qual meu saldo?')))
  assertEquals(
    textOf(sent(calls)[0]),
    'Somando 2 contas, o saldo é R$ 1.000,00. Cartão entra negativo, com o que está em aberto.',
  )
})

// ---------------------------------------------------------------------------
// Áudio (fatia 13, aditivo ao ADR 0019)
// ---------------------------------------------------------------------------

const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3])

/** Telegram e transcrição falsos: contam downloads e transcrições. */
function voiceDeps(transcript: string | null, audio: Uint8Array<ArrayBuffer> | null = OGG) {
  const counts = { downloads: 0, transcriptions: 0 }
  const files: TelegramFiles = {
    fetchVoice: () => {
      counts.downloads += 1
      return Promise.resolve(audio)
    },
  }
  const stt: Transcriber = {
    enabled: true,
    transcribe: () => {
      counts.transcriptions += 1
      return Promise.resolve(
        transcript === null
          ? { ok: false as const, reason: 'unavailable' as const }
          : { ok: true as const, text: transcript },
      )
    },
  }
  return { files, stt, counts }
}

function voiceUpdate(
  chatId: number,
  voice: Record<string, unknown> = { file_id: 'AwACAgEAAxkBAAI', duration: 4 },
  extra: Record<string, unknown> = {},
  updateId = ++updateSeq,
) {
  return {
    update_id: updateId,
    message: { message_id: 50 + updateId, chat: { id: chatId, type: 'private' }, voice, ...extra },
  }
}

Deno.test('áudio: ouve, lança pendente e responde ao áudio com "Ouvi:"', async () => {
  const v = voiceDeps('Gastei R$ 40,00 no açaí, no Inter.')
  const { handler, store, calls, logs } = setup({ stt: v.stt, files: v.files })
  store.sttGate.set(ANA, 'ok')
  const update = voiceUpdate(ANA_CHAT)
  await handler(hook(update))
  assertEquals(store.rows.length, 1)
  assertEquals(store.rows[0]?.amountCents, -4000)
  assertEquals(store.rows[0]?.description, 'Açaí')
  assertEquals(store.rows[0]?.status, 'pending_review')
  const card = sent(calls).at(-1)
  assertEquals(textOf(card).startsWith('Ouvi: "Gastei R$ 40,00 no açaí, no Inter."\n'), true)
  assertEquals(textOf(card).endsWith(FOOTERS.pendingVoice), true)
  assertEquals(card?.params.reply_parameters, {
    message_id: update.message.message_id,
    allow_sending_without_reply: true,
  })
  assertEquals(
    calls.some((c) => c.method === 'sendChatAction'),
    true,
  )
  assertEquals(store.sttAsks, [4])
  // O log não traz o que foi ouvido.
  assertEquals(
    logs.some((l) => l.includes('açaí') || l.includes('40')),
    false,
  )
})

Deno.test('áudio: número por extenso vira valor', async () => {
  const v = voiceDeps('quarenta reais no açaí no inter')
  const { handler, store } = setup({ stt: v.stt, files: v.files })
  store.sttGate.set(ANA, 'ok')
  await handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(store.rows[0]?.amountCents, -4000)
})

Deno.test('áudio: recusas sem custo não baixam, não transcrevem nem contam cota', async () => {
  const cases: [Record<string, unknown> | undefined, Record<string, unknown>, string][] = [
    [undefined, { forward_origin: { type: 'user' } }, VOICE_TEXTS.forwarded],
    [undefined, { forward_date: 1765000000 }, VOICE_TEXTS.forwarded],
    [{ file_id: 'abc', duration: 0 }, {}, VOICE_TEXTS.tooShort],
    [{ file_id: 'abc', duration: 65 }, {}, 'Esse áudio tem 1 min 05 s'],
    [{ file_id: 'abc', duration: 5, file_size: 5_000_000 }, {}, 'Esse áudio tem 5 s'],
  ]
  for (const [voice, extra, expected] of cases) {
    const v = voiceDeps('almoço 32 inter')
    const { handler, store, calls } = setup({ stt: v.stt, files: v.files })
    store.sttGate.set(ANA, 'ok')
    await handler(hook(voiceUpdate(ANA_CHAT, voice, extra)))
    assertEquals(textOf(sent(calls).at(-1)).startsWith(expected), true, expected)
    assertEquals(v.counts, { downloads: 0, transcriptions: 0 })
    assertEquals(store.sttAsks, [])
    assertEquals(store.sttChecks, 0)
    assertEquals(store.rows.length, 0)
  }
})

Deno.test('áudio: arquivo de áudio e vídeo-nota recebem dica, sem abrir', async () => {
  for (const [extra, expected] of [
    [{ audio: { file_id: 'x', duration: 3 } }, VOICE_TEXTS.audioFile],
    [{ video_note: { file_id: 'x', duration: 3 } }, VOICE_TEXTS.videoNote],
  ] as const) {
    const v = voiceDeps('almoço 32 inter')
    const { handler, calls } = setup({ stt: v.stt, files: v.files })
    await handler(
      hook({
        update_id: ++updateSeq,
        message: { message_id: 9, chat: { id: ANA_CHAT, type: 'private' }, ...extra },
      }),
    )
    assertEquals(textOf(sent(calls).at(-1)), expected)
    assertEquals(v.counts.downloads, 0)
  }
})

Deno.test('áudio: transcrição desligada, sem configuração ou sem cota', async () => {
  const off = voiceDeps('almoço 32 inter')
  const a = setup({ stt: off.stt, files: off.files })
  await a.handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(textOf(sent(a.calls).at(-1)), VOICE_TEXTS.off)
  assertEquals(off.counts.downloads, 0)

  const b = setup()
  b.store.sttGate.set(ANA, 'ok')
  await b.handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(textOf(sent(b.calls).at(-1)), VOICE_TEXTS.notConfigured)
  assertEquals(b.store.sttAsks, [])

  const limit = voiceDeps('almoço 32 inter')
  const c = setup({ stt: limit.stt, files: limit.files })
  c.store.sttGate.set(ANA, 'rate_limited')
  await c.handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(textOf(sent(c.calls).at(-1)), VOICE_TEXTS.rateLimited)
  assertEquals(limit.counts.downloads, 0)
})

Deno.test('áudio: download que falha não cobra cota', async () => {
  const v = voiceDeps('almoço 32 inter', null)
  const { handler, store, calls } = setup({ stt: v.stt, files: v.files })
  store.sttGate.set(ANA, 'ok')
  await handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(textOf(sent(calls).at(-1)), VOICE_TEXTS.downloadFailed)
  assertEquals(store.sttChecks, 1)
  assertEquals(store.sttAsks, [])
})

Deno.test('áudio: duração declarada curta não vale contra o tamanho do arquivo', async () => {
  // 200 KB a 8 KB/s dariam 25 s: cobra 25, não os 4 declarados.
  const v = voiceDeps('almoço 32 inter', new Uint8Array(200_000))
  const { handler, store } = setup({ stt: v.stt, files: v.files })
  store.sttGate.set(ANA, 'ok')
  await handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(store.sttAsks, [25])

  // 400 KB dariam 50 s: acima do teto, nem transcreve nem cobra.
  const big = voiceDeps('almoço 32 inter', new Uint8Array(400_000))
  const b = setup({ stt: big.stt, files: big.files })
  b.store.sttGate.set(ANA, 'ok')
  await b.handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(textOf(sent(b.calls).at(-1)).startsWith('Esse áudio tem 50 s'), true)
  assertEquals(big.counts.transcriptions, 0)
  assertEquals(b.store.sttAsks, [])
})

Deno.test('áudio: download ou transcrição falham, ou é ruído', async () => {
  const cases: [ReturnType<typeof voiceDeps>, string][] = [
    [voiceDeps('almoço 32 inter', null), VOICE_TEXTS.downloadFailed],
    [voiceDeps(null), VOICE_TEXTS.unavailable],
    [voiceDeps('Obrigado por assistir.'), VOICE_TEXTS.silent],
    [voiceDeps(`almoço 32 inter ${'bla '.repeat(100)}`), VOICE_TEXTS.tooLongText],
  ]
  for (const [v, expected] of cases) {
    const ai = fakeLlm({})
    const { handler, store, calls } = setup({ stt: v.stt, files: v.files, llm: ai.llm })
    store.sttGate.set(ANA, 'ok')
    store.aiGate.set(ANA, 'ok')
    await handler(hook(voiceUpdate(ANA_CHAT)))
    assertEquals(textOf(sent(calls).at(-1)), expected)
    assertEquals(store.rows.length, 0)
    assertEquals(ai.bodies.length, 0)
  }
})

Deno.test('áudio: reenvio do mesmo update não transcreve de novo', async () => {
  const v = voiceDeps('almoço 32 inter')
  const { handler, store } = setup({ stt: v.stt, files: v.files })
  store.sttGate.set(ANA, 'ok')
  const update = voiceUpdate(ANA_CHAT)
  await handler(hook(update))
  await handler(hook(update))
  assertEquals(v.counts.transcriptions, 1)
  assertEquals(store.sttAsks.length, 1)
  assertEquals(store.rows.length, 1)
})

Deno.test('áudio: chat sem vínculo não baixa nada nem responde', async () => {
  const v = voiceDeps('almoço 32 inter')
  const { handler, calls } = setup({ stt: v.stt, files: v.files })
  await handler(hook(voiceUpdate(STRANGER_CHAT)))
  assertEquals(calls.length, 0)
  assertEquals(v.counts.downloads, 0)
})

Deno.test('áudio: CPF falado é mascarado antes de virar descrição ou ir à IA', async () => {
  const v = voiceDeps('almoço 32 inter cpf 123.456.789-09')
  const { handler, store, calls } = setup({ stt: v.stt, files: v.files })
  store.sttGate.set(ANA, 'ok')
  await handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(
    calls.some((c) => String(c.params.text ?? '').includes('123.456')),
    false,
  )
  assertEquals(
    store.rows.some((r) => r.description.includes('123')),
    false,
  )
})

Deno.test('áudio sem nenhum número não vai à IA', async () => {
  const v = voiceDeps('almoço no inter')
  const ai = fakeLlm({})
  const { handler, store, calls } = setup({ stt: v.stt, files: v.files, llm: ai.llm })
  store.sttGate.set(ANA, 'ok')
  store.aiGate.set(ANA, 'ok')
  await handler(hook(voiceUpdate(ANA_CHAT)))
  assertEquals(ai.bodies.length, 0)
  assertEquals(textOf(sent(calls).at(-1)).startsWith('Ouvi: "almoço no inter"'), true)
})

Deno.test('áudio com pergunta vira pergunta', async () => {
  const v = voiceDeps('quanto gastei com mercado esse mês?')
  const { handler, store, calls } = setup({ stt: v.stt, files: v.files })
  store.sttGate.set(ANA, 'ok')
  await handler(hook(voiceUpdate(ANA_CHAT)))
  const reply = textOf(sent(calls).at(-1))
  assertEquals(reply.startsWith('Ouvi: "quanto gastei com mercado esse mês?"\n'), true)
  assertEquals(store.rows.length, 0)
})

// ---------------------------------------------------------------------------
// Antes de comprar (ADR 0026)
// ---------------------------------------------------------------------------

Deno.test('"posso comprar" simula e não lança nada', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'posso comprar um fone de 300 em 3x no cartão inter?')))
  assertEquals(store.rows.length, 0)
  const reply = textOf(sent(calls)[0])
  assertEquals(reply.startsWith('Fone de R$ 300,00 em 3x de R$ 100,00 no Cartão Inter:'), true)
  // Sem histórico de receita: olha só o limite.
  assertEquals(reply.includes('cabe no limite'), true)
  assertEquals(emojiCount(reply) <= 1, true)
})

Deno.test(
  'simulação sem preço ou com 49x pede de novo; parcelado sem cartão pergunta',
  async () => {
    const { handler, store, calls } = setup()
    await handler(hook(textUpdate(ANA_CHAT, 'posso comprar um celular?')))
    await handler(hook(textUpdate(ANA_CHAT, 'posso comprar um celular de 2400 em 49x?')))
    await handler(hook(textUpdate(ANA_CHAT, 'posso comprar um celular de 2400 em 10x no inter')))
    const replies = sent(calls).map(textOf)
    assertEquals(replies[0]?.startsWith('Faltou o preço.'), true)
    assertEquals(replies[1], 'Simulo até 48x. Manda com menos parcelas.')
    // "inter" acha o "Cartão Inter" e a conta "Inter": a conta corrente tem o nome exato.
    assertEquals(replies[2]?.startsWith('Inter é conta, não cartão.'), true)
    assertEquals(store.rows.length, 0)
  },
)

Deno.test('"posso comprar" conta no limite as parcelas que o banco não trouxe', async () => {
  const { handler, store, calls } = setup()
  // Só a 1ª de 10 parcelas de R$ 450 está gravada: o resto prende o limite de 5.000.
  const phone = {
    occurredOn: '2026-12-05',
    amountCents: -45000,
    transferId: null,
    installmentGroupId: '00000000-0000-4000-8000-0000000000aa',
    installmentNumber: 1,
    installmentCount: 10,
    description: 'Celular',
  }
  store.cards = store.cards.map((card) => ({ ...card, entries: [phone] }))
  await handler(hook(textUpdate(ANA_CHAT, 'posso comprar uma tv de 1000 em 5x no cartão inter?')))
  const reply = textOf(sent(calls)[0])
  assertEquals(reply.includes('o limite livre é R$ 500,00'), true)
})

Deno.test('"quero" guarda na geladeira com Ver se cabe e Desfazer', async () => {
  const { handler, store, calls } = setup()
  await handler(hook(textUpdate(ANA_CHAT, 'quero um fone de 300')))
  assertEquals(store.rows.length, 0)
  assertEquals(store.wishRows.length, 1)
  assertEquals(store.wishRows[0]?.title, 'fone')
  assertEquals(store.wishRows[0]?.amountCents, 30000)
  const reply = sent(calls)[0]
  assertEquals(
    textOf(reply),
    'Guardei fone de R$ 300,00 na geladeira. Sem pressa: volto a perguntar no dia 15/12. 🦥',
  )
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(reply, 'Ver se cabe'))))
  assertEquals(textOf(sent(calls)[1]).startsWith('Fone de R$ 300,00 à vista:'), true)
  await handler(hook(buttonUpdate(ANA_CHAT, buttonData(reply, 'Desfazer'))))
  assertEquals(store.wishRows.length, 0)
  const edits = calls.filter((c) => c.method === 'editMessageText')
  assertEquals(textOf(edits.at(-1)), 'Tirei fone da geladeira. Nada guardado.')
})

Deno.test(
  'lembrete: Desisti soma no placar; toque repetido ou de outra pessoa não muda nada',
  async () => {
    const { handler, store, calls } = setup()
    const wishId = 'aa000000-0000-4000-8000-000000000001'
    store.wishRows.push({
      id: wishId,
      userId: ANA,
      title: 'tênis',
      amountCents: 45000,
      installmentCount: null,
      accountId: null,
      status: 'waiting',
      remindOn: '2026-12-08',
      decidedOn: null,
    })
    const data = `wg:${shortIdOf(wishId)}`
    await handler(hook(buttonUpdate(BIA_CHAT, data)))
    assertEquals(store.wishRows[0]?.status, 'waiting')
    await handler(hook(buttonUpdate(ANA_CHAT, data)))
    assertEquals(store.wishRows[0]?.status, 'gave_up')
    const edits = calls.filter((c) => c.method === 'editMessageText').map(textOf)
    assertEquals(
      edits.at(-1),
      'Desejo esfriou: R$ 450,00 ficam com você. Este ano já são R$ 450,00. 🦥',
    )
    // Toque repetido no mesmo botão: a mesma resposta, sem perder o placar.
    await handler(hook(buttonUpdate(ANA_CHAT, data)))
    assertEquals(
      calls
        .filter((c) => c.method === 'editMessageText')
        .map(textOf)
        .at(-1),
      'Desejo esfriou: R$ 450,00 ficam com você. Este ano já são R$ 450,00. 🦥',
    )
    await handler(hook(buttonUpdate(ANA_CHAT, `wc:${shortIdOf(wishId)}`)))
    assertEquals(store.wishRows[0]?.status, 'gave_up')
    assertEquals(
      calls
        .filter((c) => c.method === 'editMessageText')
        .map(textOf)
        .at(-1),
      'Esse desejo já foi resolvido. Manda /geladeira para ver os outros.',
    )
  },
)

Deno.test('/geladeira lista os desejos abertos e o placar', async () => {
  const { handler, store, calls } = setup()
  store.wishRows.push(
    {
      id: 'aa000000-0000-4000-8000-000000000002',
      userId: ANA,
      title: 'fone',
      amountCents: 30000,
      installmentCount: null,
      accountId: null,
      status: 'waiting',
      remindOn: '2026-12-15',
      decidedOn: null,
    },
    {
      id: 'aa000000-0000-4000-8000-000000000003',
      userId: ANA,
      title: 'jaqueta',
      amountCents: 94000,
      installmentCount: null,
      accountId: null,
      status: 'gave_up',
      remindOn: '2026-11-01',
      decidedOn: '2026-11-02',
    },
  )
  await handler(hook(textUpdate(ANA_CHAT, '/geladeira')))
  assertEquals(
    textOf(sent(calls)[0]),
    'Na geladeira (1 desejo, R$ 300,00):\n1. fone · R$ 300,00 · pergunto em 15/12\nEste ano você deixou de gastar R$ 940,00.',
  )
})

Deno.test('"Ainda quero" simula uma vez e deixa Desisti e Comprei à mão', async () => {
  const { handler, store, calls } = setup()
  const wishId = 'aa000000-0000-4000-8000-000000000004'
  store.wishRows.push({
    id: wishId,
    userId: ANA,
    title: 'tênis',
    amountCents: 45000,
    installmentCount: null,
    accountId: null,
    status: 'waiting',
    remindOn: '2026-12-08',
    decidedOn: null,
  })
  const data = `wq:${shortIdOf(wishId)}`
  await handler(hook(buttonUpdate(ANA_CHAT, data)))
  await handler(hook(buttonUpdate(ANA_CHAT, data)))
  assertEquals(store.wishRows[0]?.status, 'still_want')
  const edit = calls.filter((c) => c.method === 'editMessageText').at(-1)
  assertEquals(textOf(edit).startsWith('Tênis (R$ 450,00): ainda quer.'), true)
  const buttons = JSON.stringify(edit?.params.reply_markup)
  assertEquals(buttons.includes('Desisti') && buttons.includes('Comprei'), true)
  // A simulação vai uma vez só, mesmo com o toque repetido.
  assertEquals(sent(calls).filter((c) => textOf(c).startsWith('Tênis de R$ 450,00')).length, 1)
})

Deno.test('frase de desejo não vai à IA, nem com a IA ligada (regra 5)', async () => {
  const ai = fakeLlm({})
  const { handler, store } = setup({ llm: ai.llm })
  store.aiGate.set(ANA, 'ok')
  await handler(hook(textUpdate(ANA_CHAT, 'quero um fone de 300')))
  await handler(
    hook(textUpdate(ANA_CHAT, 'posso comprar um celular de 2400 em 10x no cartão inter?')),
  )
  assertEquals(ai.bodies.length, 0)
  assertEquals(store.wishRows.length, 1)
})

Deno.test('parcela abaixo de 1 centavo pede para conferir o valor', async () => {
  const { handler, calls } = setup()
  await handler(
    hook(textUpdate(ANA_CHAT, 'posso comprar um chiclete de 0,30 em 48x no cartão inter?')),
  )
  assertEquals(
    textOf(sent(calls)[0]),
    'Com esse preço, a parcela fica abaixo de 1 centavo. Confere o valor e as parcelas?',
  )
})
