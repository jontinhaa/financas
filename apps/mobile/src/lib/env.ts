import { isServerKey } from '@financas/app-data/lib/serverKey.ts'
import Constants from 'expo-constants'

export interface AppEnv {
  /** null = este APK foi gerado sem servidor; só a demonstração funciona. */
  supabase: { url: string; key: string } | null
  webUrl: string | null
  /** Nome do bot do Telegram, sem o @. null = o vínculo é feito mandando a mensagem à mão. */
  telegramBot: string | null
  /** Demonstração com dados inventados: só no APK de teste. */
  demo: boolean
  version: string
  /** Número que só cresce: é por ele que o app sabe se está em dia. */
  build: number
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const https = (value: string) => (/^https:\/\/[^\s/]+/.test(value) ? value : null)

/** 5 a 32 letras, números ou _: a regra do Telegram. */
const BOT = /^@?([A-Za-z0-9_]{5,32})$/

export function parseEnv(extra: Record<string, unknown>, version: string, build = 0): AppEnv {
  const url = https(text(extra.supabaseUrl))
  const key = text(extra.supabaseKey)
  if (key !== '' && isServerKey(key)) {
    throw new Error('Este APK recebeu a chave secreta do Supabase. Gere de novo com a pública.')
  }
  return {
    supabase: url !== null && key.length >= 20 ? { url, key } : null,
    webUrl: https(text(extra.webUrl)),
    telegramBot: BOT.exec(text(extra.telegramBot))?.[1] ?? null,
    demo: extra.demo === true,
    version,
    build,
  }
}

export const env = parseEnv(
  Constants.expoConfig?.extra ?? {},
  Constants.expoConfig?.version ?? '0.0.0',
  Constants.expoConfig?.android?.versionCode ?? 0,
)
