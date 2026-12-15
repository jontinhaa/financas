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

/** Token e endereço validados, ou null (e o log diz por quê, sem o token). */
function apiEnv(log: (message: string) => void): { apiBase: string; token: string } | null {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
  if (token === '') return null
  const apiBase = (Deno.env.get('TELEGRAM_API_BASE') ?? DEFAULT_API_BASE).replace(/\/+$/, '')
  if (!isAllowedApiBase(apiBase)) {
    log('telegram: TELEGRAM_API_BASE recusado (só a API oficial ou um endereço local)')
    return null
  }
  return { apiBase, token }
}

/** null quando TELEGRAM_BOT_TOKEN não está configurado ou o endereço não é aceito. */
export function telegramApiFromEnv(log: (message: string) => void): TelegramApi | null {
  const env = apiEnv(log)
  if (env === null) return null
  const { apiBase, token } = env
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

// ---------------------------------------------------------------------------
// Download do áudio de voz (fatia 13)
// ---------------------------------------------------------------------------

/**
 * Baixa o áudio de voz de uma mensagem. O endereço do arquivo leva o token do
 * bot (`/file/bot<token>/<caminho>`), então ele é montado e usado só aqui
 * dentro: nunca sai em retorno, log ou erro. O log diz só a etapa que falhou.
 */
export interface TelegramFiles {
  /** null quando falha, passa do tamanho ou não é um áudio Ogg. */
  fetchVoice(fileId: string): Promise<Uint8Array<ArrayBuffer> | null>
}

/** Áudio de voz de 30 s em Opus fica perto de 100 KB; 1 MB é folga. */
export const VOICE_MAX_BYTES = 1_048_576

/** Caminho que o getFile devolve para voz ("voice/file_12.oga"). Nada de "..". */
const VOICE_PATH = /^voice\/[A-Za-z0-9_\-][A-Za-z0-9_\-.]*$/

const FILE_ID = /^[A-Za-z0-9_-]{1,200}$/

export interface TelegramFilesDeps {
  apiBase: string
  token: string
  fetch?: typeof fetch
  log: (message: string) => void
  timeoutMs?: number
}

/** Lê o corpo em pedaços e desiste ao passar do teto (não confia no tamanho declarado). */
async function readCapped(
  res: Response,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = res.body?.getReader()
  if (reader === undefined) return null
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(new ArrayBuffer(total))
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

const isOgg = (bytes: Uint8Array) =>
  bytes.length >= 4 &&
  bytes[0] === 0x4f &&
  bytes[1] === 0x67 &&
  bytes[2] === 0x67 &&
  bytes[3] === 0x53

export function createTelegramFiles(deps: TelegramFilesDeps): TelegramFiles {
  const doFetch = deps.fetch ?? fetch
  const timeoutMs = deps.timeoutMs ?? 8000
  return {
    async fetchVoice(fileId) {
      if (!FILE_ID.test(fileId)) {
        deps.log('telegram: file_id fora do formato')
        return null
      }
      let path: unknown
      try {
        const res = await doFetch(`${deps.apiBase}/bot${deps.token}/getFile`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file_id: fileId }),
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'error',
        })
        if (!res.ok) {
          await res.body?.cancel()
          deps.log(`telegram: getFile respondeu ${String(res.status)}`)
          return null
        }
        path = ((await res.json()) as { result?: { file_path?: unknown } } | null)?.result
          ?.file_path
      } catch {
        deps.log('telegram: getFile falhou')
        return null
      }
      if (typeof path !== 'string' || !VOICE_PATH.test(path) || path.includes('..')) {
        deps.log('telegram: caminho do arquivo fora do formato')
        return null
      }
      try {
        const res = await doFetch(`${deps.apiBase}/file/bot${deps.token}/${path}`, {
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'error',
        })
        if (!res.ok) {
          await res.body?.cancel()
          deps.log(`telegram: download respondeu ${String(res.status)}`)
          return null
        }
        const bytes = await readCapped(res, VOICE_MAX_BYTES)
        if (bytes === null) {
          deps.log('telegram: áudio grande demais')
          return null
        }
        if (!isOgg(bytes)) {
          deps.log('telegram: arquivo não é Ogg')
          return null
        }
        return bytes
      } catch {
        deps.log('telegram: download falhou')
        return null
      }
    },
  }
}

/** null quando o bot não tem token (aí ele nem responde). */
export function telegramFilesFromEnv(log: (message: string) => void): TelegramFiles | null {
  const env = apiEnv(log)
  return env === null ? null : createTelegramFiles({ ...env, log })
}
