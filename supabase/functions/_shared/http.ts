/**
 * Respostas HTTP padronizadas das Edge Functions.
 *
 * Erro sempre no formato { error: { code } }, sem mensagem interna nem stack:
 * o app traduz o código para texto em pt-BR. CORS só para as origens listadas em
 * ALLOWED_ORIGINS (separadas por vírgula); sem a variável, nenhuma origem de
 * navegador é aceita (falha fechada).
 */

export type ErrorCode =
  | 'method_not_allowed'
  | 'invalid_input'
  | 'unauthorized'
  | 'mfa_required'
  | 'reauth_required'
  | 'invalid_code'
  | 'email_mismatch'
  | 'rate_limited'
  | 'ai_off'
  | 'ai_unavailable'
  | 'internal'

const STATUS: Record<ErrorCode, number> = {
  method_not_allowed: 405,
  invalid_input: 400,
  unauthorized: 401,
  mfa_required: 403,
  reauth_required: 403,
  invalid_code: 400,
  email_mismatch: 400,
  rate_limited: 429,
  ai_off: 403,
  ai_unavailable: 503,
  internal: 500,
}

export function corsHeaders(origin: string | null, allowedOrigins: readonly string[]): Headers {
  const headers = new Headers({ Vary: 'Origin' })
  if (origin !== null && allowedOrigins.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    headers.set(
      'Access-Control-Allow-Headers',
      'authorization, apikey, content-type, x-client-info',
    )
    headers.set('Access-Control-Max-Age', '600')
  }
  return headers
}

export function parseAllowedOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)
}

export function jsonResponse(status: number, body: unknown, cors: Headers): Response {
  const headers = new Headers(cors)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(body), { status, headers })
}

export function errorResponse(code: ErrorCode, cors: Headers): Response {
  return jsonResponse(STATUS[code], { error: { code } }, cors)
}

/** Lê o corpo como JSON sem estourar exceção; corpo inválido vira `undefined`. */
export async function readJson(req: Request, maxBytes = 4096): Promise<unknown> {
  const text = await req.text()
  if (text.length === 0 || text.length > maxBytes) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}
