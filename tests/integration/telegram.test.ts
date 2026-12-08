/**
 * Bot do Telegram contra o Supabase local (ADR 0018): o app gera o link pelo
 * adaptador real, o "Telegram" (este teste) chama a função telegram com o
 * segredo do webhook, e o efeito aparece no banco. A função local não fala com
 * o Telegram de verdade (token falso e API numa porta que não responde).
 */
import { beforeAll, describe, expect, it } from 'vitest'

import type { LedgerGateway } from '../../apps/web/src/features/ledger/data/ledgerGateway.ts'
import { createSupabaseLedgerGateway } from '../../apps/web/src/features/ledger/data/supabaseLedgerGateway.ts'
import { createReadyUser, env, type ReadyUser } from './support.ts'

/** O mesmo do supabase/config.jsonc: só do ambiente local. */
const LOCAL_TELEGRAM_SECRET = 'local-only-telegram-secret' // gitleaks:allow

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

// update_id e chat_id únicos por execução: o banco local guarda os já vistos.
let updateId = Date.now() * 10
const chatId = 700_000_000 + Math.floor(Math.random() * 100_000_000)
const strangerChatId = chatId + 1

function textUpdate(chat: number, text: string, id = ++updateId) {
  return {
    update_id: id,
    message: { message_id: id % 100_000, chat: { id: chat, type: 'private' }, text },
  }
}

async function sendUpdate(body: unknown, secret: string | null = LOCAL_TELEGRAM_SECRET) {
  const headers: Record<string, string> = {
    apikey: env.publishableKey,
    'Content-Type': 'application/json',
  }
  if (secret !== null) headers['X-Telegram-Bot-Api-Secret-Token'] = secret
  const res = await fetch(`${env.url}/functions/v1/telegram`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  await res.body?.cancel()
  return res.status
}

async function telegramPending(gateway: LedgerGateway) {
  return value(await gateway.listPendingReview()).filter((t) => t.source === 'telegram')
}

describe('bot do Telegram pela função telegram', () => {
  let ana: ReadyUser
  let gateway: LedgerGateway

  beforeAll(async () => {
    ana = await createReadyUser('telegram-a')
    gateway = createSupabaseLedgerGateway(ana.client)
    value(
      await gateway.createAccount({
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    )
  })

  it('sem o segredo do webhook, recusa', async () => {
    expect(await sendUpdate(textUpdate(chatId, '/start x'), null)).toBe(401)
    expect(await sendUpdate(textUpdate(chatId, '/start x'), 'segredo-errado-de-teste')).toBe(401)
  })

  it('o link gerado no app vincula o chat, uma vez só', async () => {
    expect(value(await gateway.getTelegramLink())).toEqual({ state: 'unlinked' })
    const token = value(await gateway.createTelegramLinkToken())
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/)

    expect(await sendUpdate(textUpdate(chatId, `/start ${token}`))).toBe(200)
    expect(value(await gateway.getTelegramLink()).state).toBe('linked')

    // O mesmo token em outro chat não vale mais.
    expect(await sendUpdate(textUpdate(strangerChatId, `/start ${token}`))).toBe(200)
    expect(await sendUpdate(textUpdate(strangerChatId, 'almoço 99 inter'))).toBe(200)
    expect(await telegramPending(gateway)).toEqual([])
  })

  it('a frase vira lançamento pendente uma vez só, mesmo com o update reenviado', async () => {
    const update = textUpdate(chatId, 'almoço 32 inter')
    expect(await sendUpdate(update)).toBe(200)
    expect(await sendUpdate(update)).toBe(200)

    const pending = await telegramPending(gateway)
    expect(pending).toHaveLength(1)
    expect(pending[0]).toMatchObject({
      description: 'Almoço',
      amountCents: -3200,
      status: 'pending_review',
      source: 'telegram',
    })
  })

  it('desvincular pelo app faz o bot ignorar o chat', async () => {
    value(await gateway.unlinkTelegram())
    expect(value(await gateway.getTelegramLink())).toEqual({ state: 'unlinked' })
    expect(await sendUpdate(textUpdate(chatId, 'jantar 50 inter'))).toBe(200)
    expect(await telegramPending(gateway)).toHaveLength(1)
  })
})
