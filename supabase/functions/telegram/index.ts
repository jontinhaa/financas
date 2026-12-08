import { adminClient } from '../_shared/supabase.ts'
import { createTelegramHandler, type TelegramApi } from './handler.ts'
import { supabaseBotStore } from './store.ts'

/** Endereço da Bot API. No local aponta para um lugar que não responde (config.jsonc). */
const apiBase = Deno.env.get('TELEGRAM_API_BASE') ?? 'https://api.telegram.org'
const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''

const api: TelegramApi = {
  async call(method, params) {
    if (token === '') {
      console.log('telegram: TELEGRAM_BOT_TOKEN ausente')
      return false
    }
    try {
      const res = await fetch(`${apiBase}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(8000),
      })
      // O corpo da resposta não vai para o log: pode ecoar o texto mandado.
      await res.body?.cancel()
      if (!res.ok) console.log(`telegram: ${method} respondeu ${String(res.status)}`)
      return res.ok
    } catch {
      console.log(`telegram: ${method} falhou`)
      return false
    }
  },
}

Deno.serve(
  createTelegramHandler({
    secret: Deno.env.get('TELEGRAM_WEBHOOK_SECRET'),
    openStore: () => supabaseBotStore(adminClient()),
    api,
    now: () => new Date(),
    log: (message) => console.log(message),
  }),
)
