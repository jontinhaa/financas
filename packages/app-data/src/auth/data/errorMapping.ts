/**
 * Tradução dos erros do Supabase (Auth, PostgREST e das nossas Edge Functions)
 * para os códigos do domínio. Lugar único: a interface nunca vê código cru.
 */
import type { AuthErrorCode } from '../domain/errors.ts'

const AUTH_CODES: Record<string, AuthErrorCode> = {
  invalid_credentials: 'invalid_credentials',
  email_not_confirmed: 'email_not_confirmed',
  weak_password: 'weak_password',
  same_password: 'same_password',
  signup_disabled: 'signup_closed',
  over_request_rate_limit: 'rate_limited',
  over_email_send_rate_limit: 'rate_limited',
  otp_expired: 'link_invalid',
  otp_disabled: 'link_invalid',
  flow_state_expired: 'link_invalid',
  flow_state_not_found: 'link_invalid',
  bad_code_verifier: 'link_invalid',
  mfa_verification_failed: 'invalid_code',
  mfa_verification_rejected: 'invalid_code',
  mfa_challenge_expired: 'invalid_code',
  insufficient_aal: 'insufficient_aal',
  // secure_password_change: login há mais de 24 h pede reautenticação para
  // trocar a senha. Sair e entrar de novo resolve, sem fluxo extra de código.
  reauthentication_needed: 'recent_login_required',
  reauthentication_not_valid: 'recent_login_required',
}

/** Erro do Supabase Auth (AuthError: code, status, name). */
export function mapAuthError(error: {
  code?: string | undefined
  status?: number | undefined
  name?: string
}): AuthErrorCode {
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return 'network'
  if (error.code !== undefined && error.code in AUTH_CODES)
    return AUTH_CODES[error.code] ?? 'unknown'
  if (error.status === 429) return 'rate_limited'
  return 'unknown'
}

/** Erro do cadastro: o hook "before user created" recusa com 403. */
export function mapSignUpError(error: {
  code?: string | undefined
  status?: number | undefined
  name?: string
}): AuthErrorCode {
  if (error.status === 403) return 'signup_closed'
  return mapAuthError(error)
}

/** Erro do PostgREST (tabelas e RPCs). */
export function mapDataError(error: { code?: string | undefined }): AuthErrorCode {
  // O supabase-js devolve código vazio quando a requisição nem chegou.
  if (error.code === undefined || error.code === '') return 'network'
  if (error.code === 'PT429') return 'rate_limited'
  // 42501: a RLS ou um GRANT recusou. No app, quase sempre é sessão sem 2FA.
  if (error.code === '42501') return 'insufficient_aal'
  return 'unknown'
}

const FUNCTION_CODES: Record<string, AuthErrorCode> = {
  invalid_code: 'invalid_code',
  rate_limited: 'rate_limited',
  reauth_required: 'reauth_required',
  email_mismatch: 'email_mismatch',
  mfa_required: 'insufficient_aal',
  unauthorized: 'insufficient_aal',
}

/** Erro das nossas Edge Functions: corpo { error: { code } }. */
export function mapFunctionError(body: unknown): AuthErrorCode {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const inner = body.error
    if (typeof inner === 'object' && inner !== null && 'code' in inner) {
      const code = inner.code
      if (typeof code === 'string') return FUNCTION_CODES[code] ?? 'unknown'
    }
  }
  return 'unknown'
}
