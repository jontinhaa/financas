import { parseAllowedOrigins } from '../_shared/http.ts'
import { adminClient, verifyToken } from '../_shared/supabase.ts'
import { createMfaRecoveryHandler } from './handler.ts'

Deno.serve(
  createMfaRecoveryHandler({
    allowedOrigins: parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS')),
    verifyToken,

    async consumeRecoveryCode(userId, code) {
      const { data, error } = await adminClient().rpc('consume_recovery_code', {
        p_user_id: userId,
        p_code: code,
      })
      if (error?.code === 'PT429') return 'rate_limited'
      if (error !== null) throw new Error('consume_recovery_code falhou')
      return typeof data === 'string' ? { codeId: data } : 'invalid'
    },

    async releaseRecoveryCode(userId, codeId) {
      const { error } = await adminClient().rpc('release_recovery_code', {
        p_user_id: userId,
        p_code_id: codeId,
      })
      if (error !== null) throw new Error('release_recovery_code falhou')
    },

    async discardRecoveryCodes(userId) {
      const { error } = await adminClient().rpc('discard_recovery_codes', { p_user_id: userId })
      if (error !== null) throw new Error('discard_recovery_codes falhou')
    },

    async removeTotpFactors(userId) {
      const admin = adminClient()
      const { data, error } = await admin.auth.admin.mfa.listFactors({ userId })
      if (error !== null) throw new Error('listFactors falhou')
      for (const factor of data.factors) {
        if (factor.factor_type !== 'totp') continue
        const removed = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId })
        if (removed.error !== null) throw new Error('deleteFactor falhou')
      }
    },

    async signOutOtherSessions(token) {
      const { error } = await adminClient().auth.admin.signOut(token, 'others')
      if (error !== null) throw new Error('signOut falhou')
    },
  }),
)
