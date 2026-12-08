/**
 * Chamada à Bot API do Telegram, usada pelo bot (telegram) e pela entrega dos
 * avisos (monitors). Nunca lança: devolve false quando falha. O log só traz o
 * método e o status, nunca o corpo (pode ecoar o texto mandado) nem o token.
 */
export interface TelegramApi {
  call(method: string, params: Record<string, unknown>): Promise<boolean>
}

/** Endereço da Bot API. No local aponta para um lugar que não responde (config.jsonc). */
const DEFAULT_API_BASE = 'https://api.telegram.org'

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * O token vai no caminho da URL, então o endereço só pode ser a API oficial ou
 * um dublê na própria máquina (testes locais). Qualquer outro valor é recusado.
 */
export function isAllowedApiBase(value: string): boolean {
  if (value === DEFAULT_API_BASE) return true
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  return (
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    LOCAL_HOSTS.has(url.hostname) &&
    url.username === '' &&
    url.password === '' &&
    (url.pathname === '/' || url.pathname === '') &&
    url.search === '' &&
    url.hash === ''
  )
}

/** null quando TELEGRAM_BOT_TOKEN não está configurado ou o endereço não é aceito. */
export function telegramApiFromEnv(log: (message: string) => void): TelegramApi | null {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
  if (token === '') return null
  const apiBase = (Deno.env.get('TELEGRAM_API_BASE') ?? DEFAULT_API_BASE).replace(/\/+$/, '')
  if (!isAllowedApiBase(apiBase)) {
    log('telegram: TELEGRAM_API_BASE recusado (só a API oficial ou um endereço local)')
    return null
  }
  return {
    async call(method, params) {
      try {
        const res = await fetch(`${apiBase}/bot${token}/${method}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(8000),
        })
        await res.body?.cancel()
        if (!res.ok) log(`telegram: ${method} respondeu ${String(res.status)}`)
        return res.ok
      } catch {
        log(`telegram: ${method} falhou`)
        return false
      }
    },
  }
}
