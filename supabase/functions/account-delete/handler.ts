/**
 * Exclusão da conta (LGPD, direito de eliminação).
 *
 * Ação irreversível, então pede três coisas: sessão com 2FA (aal2), código TOTP
 * confirmado há no máximo 10 minutos e o e-mail da conta digitado de novo.
 * Apagar o usuário no Auth apaga todos os dados em cascata (FKs on delete
 * cascade para auth.users; testado em supabase/tests).
 */
import { z } from 'zod'

import { bearerToken, isAppToken, secondsSinceTotp, type Claims } from '../_shared/auth.ts'
import { corsHeaders, errorResponse, jsonResponse, readJson } from '../_shared/http.ts'

export const RECENT_TOTP_SECONDS = 10 * 60

export interface AccountDeleteDeps {
  allowedOrigins: readonly string[]
  verifyToken(token: string): Promise<Claims | null>
  deleteUser(userId: string): Promise<void>
  nowSeconds(): number
}

const bodySchema = z.object({ email: z.string().max(320) })

export function createAccountDeleteHandler(deps: AccountDeleteDeps) {
  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req.headers.get('Origin'), deps.allowedOrigins)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (req.method !== 'POST') return errorResponse('method_not_allowed', cors)

    try {
      const token = bearerToken(req)
      const claims = token === null ? null : await deps.verifyToken(token)
      if (claims === null || isAppToken(claims)) return errorResponse('unauthorized', cors)
      if (claims.aal !== 'aal2') return errorResponse('mfa_required', cors)

      const elapsed = secondsSinceTotp(claims, deps.nowSeconds())
      if (elapsed === null || elapsed > RECENT_TOTP_SECONDS)
        return errorResponse('reauth_required', cors)

      const body = bodySchema.safeParse(await readJson(req))
      if (!body.success) return errorResponse('invalid_input', cors)

      const typed = body.data.email.trim().toLowerCase()
      if (claims.email === undefined || typed !== claims.email.toLowerCase()) {
        return errorResponse('email_mismatch', cors)
      }

      await deps.deleteUser(claims.sub)
      return jsonResponse(200, { ok: true }, cors)
    } catch {
      console.error('account-delete: falha interna')
      return errorResponse('internal', cors)
    }
  }
}
