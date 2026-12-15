import { llmRouterFromEnv } from '../_shared/llm/index.ts'
import { adminClient } from '../_shared/supabase.ts'
import { transcriberFromEnv } from '../_shared/stt/index.ts'
import { telegramApiFromEnv, telegramFilesFromEnv } from '../_shared/telegramApi.ts'
import { createTelegramHandler, type TelegramApi } from './handler.ts'
import { supabaseBotStore } from './store.ts'

const log = (message: string) => console.log(message)

/** Sem token, o bot não responde nada (e o log avisa). */
const api: TelegramApi = telegramApiFromEnv(log) ?? {
  call() {
    log('telegram: TELEGRAM_BOT_TOKEN ausente')
    return Promise.resolve(false)
  },
}

Deno.serve(
  createTelegramHandler({
    secret: Deno.env.get('TELEGRAM_WEBHOOK_SECRET'),
    openStore: () => supabaseBotStore(adminClient()),
    api,
    now: () => new Date(),
    log,
    llm: llmRouterFromEnv(log),
    stt: transcriberFromEnv(log),
    files: telegramFilesFromEnv(log),
  }),
)
