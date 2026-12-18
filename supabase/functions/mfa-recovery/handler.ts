/**
 * Recuperação do 2FA com código de recuperação (ADR 0011).
 *
 * Quem perdeu o celular entra com e-mail e senha (sessão aal1) e manda um dos
 * códigos que guardou. Se o código vale: ele é queimado, os fatores TOTP são
 * removidos, o resto do lote deixa de valer, as outras sessões caem, e o app
 * leva a pessoa a ativar o 2FA de novo e a guardar um lote novo.
 *
 * Aviso por e-mail: a remoção pela API admin NÃO dispara o e-mail "2FA removido"
 * do Auth (conferido no Supabase local). O aviso que chega é o "2FA ativado",
 * quando a pessoa cadastra o fator novo; o evento fica em security_events.
 *
 * Se a remoção do fator falhar, o código é devolvido: a pessoa tenta de novo
 * sem perder um código à toa.
 *
 * A lógica recebe as dependências por parâmetro (injeção), para ser testada
 * sem rede em handler.test.ts. A ligação com o Supabase fica em index.ts.
 */
import { z } from 'zod'

import { normalizeRecoveryCode } from '../../../packages/core/src/auth/recoveryCode.ts'
import { bearerToken, isAppToken, type Claims } from '../_shared/auth.ts'
import { corsHeaders, errorResponse, jsonResponse, readJson } from '../_shared/http.ts'

export interface MfaRecoveryDeps {
  allowedOrigins: readonly string[]
  verifyToken(token: string): Promise<Claims | null>
  /** Queima o código e devolve o id dele, ou o motivo da recusa. */
  consumeRecoveryCode(
    userId: string,
    code: string,
  ): Promise<{ codeId: string } | 'invalid' | 'rate_limited'>
  /** Devolve o código queimado (a recuperação não terminou). */
  releaseRecoveryCode(userId: string, codeId: string): Promise<void>
  /** Invalida o resto do lote (a recuperação terminou). */
  discardRecoveryCodes(userId: string): Promise<void>
  removeTotpFactors(userId: string): Promise<void>
  signOutOtherSessions(token: string): Promise<void>
}

const bodySchema = z.object({ code: z.string().max(40) })

export function createMfaRecoveryHandler(deps: MfaRecoveryDeps) {
  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req.headers.get('Origin'), deps.allowedOrigins)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (req.method !== 'POST') return errorResponse('method_not_allowed', cors)

    try {
      const token = bearerToken(req)
      const claims = token === null ? null : await deps.verifyToken(token)
      if (token === null || claims === null || isAppToken(claims)) {
        return errorResponse('unauthorized', cors)
      }

      const body = bodySchema.safeParse(await readJson(req))
      if (!body.success) return errorResponse('invalid_input', cors)

      const code = normalizeRecoveryCode(body.data.code)
      if (code === null) return errorResponse('invalid_code', cors)

      const result = await deps.consumeRecoveryCode(claims.sub, code)
      if (result === 'rate_limited') return errorResponse('rate_limited', cors)
      if (result === 'invalid') return errorResponse('invalid_code', cors)

      try {
        await deps.removeTotpFactors(claims.sub)
      } catch (error) {
        await deps.releaseRecoveryCode(claims.sub, result.codeId)
        throw error
      }
      await deps.discardRecoveryCodes(claims.sub)
      await deps.signOutOtherSessions(token)
      return jsonResponse(200, { ok: true }, cors)
    } catch {
      // Sem detalhes no log: nada de e-mail, código ou token.
      console.error('mfa-recovery: falha interna')
      return errorResponse('internal', cors)
    }
  }
}
