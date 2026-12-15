/**
 * Validade da sessão do MCP e conferência da chave do Supabase.
 *
 * A sessão do Supabase dura enquanto o refresh token for válido. O MCP põe um
 * limite a mais, do lado de cá: depois de N dias (30 por padrão) a pessoa
 * entra de novo, com senha e 2FA. Assim um arquivo de sessão esquecido no PC
 * não vale para sempre.
 */
export const DEFAULT_SESSION_DAYS = 30
export const MAX_SESSION_DAYS = 90

const DAY_MS = 24 * 60 * 60 * 1000

/** Dias de validade a partir do texto da variável de ambiente (vazio = padrão). */
export function sessionDays(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_SESSION_DAYS
  const days = Number(raw)
  if (!Number.isInteger(days) || days < 1 || days > MAX_SESSION_DAYS) return DEFAULT_SESSION_DAYS
  return days
}

/** true = passou do prazo (ou a data gravada não faz sentido). */
export function sessionExpired(loggedInAt: string, now: Date, days: number): boolean {
  const start = Date.parse(loggedInAt)
  if (Number.isNaN(start)) return true
  if (start > now.getTime() + 60_000) return true
  return now.getTime() - start > days * DAY_MS
}

export type KeyProblem = 'secret_key' | 'service_role' | 'unknown_format'

/**
 * A chave tem que ser a pública (publishable ou anon). Com a secreta (ou a
 * service_role), o MCP passaria por cima da RLS e do 2FA: recusamos antes de
 * gravar.
 */
export function checkPublishableKey(key: string): KeyProblem | null {
  const value = key.trim()
  if (value.startsWith('sb_secret_')) return 'secret_key'
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(value)) return null
  const parts = value.split('.')
  if (parts.length !== 3) return 'unknown_format'
  const role = jwtRole(parts[1] ?? '')
  if (role === 'anon') return null
  if (role === 'service_role') return 'service_role'
  return 'unknown_format'
}

function jwtRole(payload: string): string | null {
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const json: unknown = JSON.parse(atob(padded))
    if (typeof json !== 'object' || json === null || !('role' in json)) return null
    return typeof json.role === 'string' ? json.role : null
  } catch {
    return null
  }
}

/** Endereço do projeto: https sempre; http só no Supabase local (testes). */
export function checkSupabaseUrl(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return false
  }
  if (parsed.username !== '' || parsed.password !== '') return false
  if (parsed.protocol === 'https:') return true
  return (
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  )
}
