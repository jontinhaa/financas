/**
 * Um adaptador para todos os provedores: POST {baseUrl}/chat/completions no
 * formato da OpenAI, com resposta em JSON no formato pedido (modo `strict`).
 *
 * Nunca lança. Classifica a falha para o roteador decidir o que fazer:
 * - rate_limited (429): espera o `retry-after` antes de tentar de novo;
 * - unavailable (5xx, timeout, rede): vai para o próximo e conta a falha;
 * - auth (401/403): chave errada ou sem permissão, pausa longa;
 * - bad_request (400, 404, 422): modelo ou formato não aceito, pausa longa;
 * - bad_output: respondeu, mas não veio um JSON utilizável.
 *
 * O corpo leva só o que está aqui (a regra 5 do AGENTS.md tem teste).
 */
import type { ProviderConfig } from './config.ts'

export type FailureKind = 'rate_limited' | 'unavailable' | 'auth' | 'bad_request' | 'bad_output'

export type CallOutcome =
  | { ok: true; json: unknown }
  | { ok: false; kind: FailureKind; status: number | null; retryAfterMs: number | null }

export interface ChatRequest {
  name: string
  system: string
  user: string
  jsonSchema: Record<string, unknown>
}

/** Espaço para o raciocínio do gpt-oss e para o JSON, que é curto. */
export const MAX_TOKENS = 1024
/** Mais que isso, desistimos do provedor por agora em vez de esperar. */
const MAX_RETRY_AFTER_MS = 10 * 60_000

/** `retry-after` em segundos ou como data HTTP. */
export function retryAfterMs(header: string | null, nowMs: number): number | null {
  if (header === null || header.trim() === '') return null
  const seconds = Number(header)
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - nowMs
  if (!Number.isFinite(ms) || ms < 0) return null
  return Math.min(Math.ceil(ms), MAX_RETRY_AFTER_MS)
}

export function chatBody(provider: ProviderConfig, request: ChatRequest) {
  return {
    model: provider.model,
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: request.user },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: request.name, strict: true, schema: request.jsonSchema },
    },
    temperature: 0,
    max_tokens: MAX_TOKENS,
  }
}

const fail = (
  kind: FailureKind,
  status: number | null,
  retry: number | null = null,
): CallOutcome => ({
  ok: false,
  kind,
  status,
  retryAfterMs: retry,
})

export function classify(status: number): FailureKind {
  if (status === 429) return 'rate_limited'
  if (status === 401 || status === 403) return 'auth'
  if (status === 400 || status === 404 || status === 422) return 'bad_request'
  return 'unavailable'
}

/** O texto da resposta, lido como JSON. Alguns modelos embrulham em ```json. */
function contentJson(body: unknown): unknown {
  const content = (body as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]
    ?.message?.content
  if (typeof content !== 'string') return undefined
  const text = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

export async function callChat(
  provider: ProviderConfig,
  request: ChatRequest,
  deps: { fetch: typeof fetch; signal: AbortSignal; nowMs: number },
): Promise<CallOutcome> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (provider.apiKey !== '') headers.Authorization = `Bearer ${provider.apiKey}`
  let res: Response
  try {
    res = await deps.fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(chatBody(provider, request)),
      signal: deps.signal,
      // A URL foi validada; um redirecionamento levaria a frase para outro destino.
      redirect: 'error',
    })
  } catch {
    return fail('unavailable', null)
  }
  if (!res.ok) {
    await res.body?.cancel()
    const kind = classify(res.status)
    const retry =
      kind === 'rate_limited' ? retryAfterMs(res.headers.get('retry-after'), deps.nowMs) : null
    return fail(kind, res.status, retry)
  }
  let body: unknown
  try {
    body = await res.json()
  } catch {
    // Estourou o tempo no meio da leitura: o provedor está lento, não errado.
    return fail(deps.signal.aborted ? 'unavailable' : 'bad_output', res.status)
  }
  const json = contentJson(body)
  return json === undefined ? fail('bad_output', res.status) : { ok: true, json }
}
