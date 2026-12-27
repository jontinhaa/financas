/**
 * Adaptador real da porta AuthGateway, sobre o supabase-js.
 *
 * Toda regra de segurança vive no servidor (Auth, RLS, Edge Functions); aqui só
 * chamamos a API e traduzimos o resultado. Nada de token, e-mail ou senha em log.
 */
import { FunctionsHttpError, isAuthRetryableFetchError } from '@supabase/supabase-js'

import { PRIVACY_POLICY_VERSION } from '../../legal/policy.ts'
import type { AppSupabaseClient } from '../../lib/supabaseTypes.ts'
import { fail, ok, type Result } from '../domain/errors.ts'
import type { AuthChange, AuthGateway, EmailLinkType, SessionData } from './authGateway.ts'

/** 401/403 do Auth: a sessão não vale mais (usuário apagado, token revogado). */
function isSessionGone(error: { status?: number | undefined }): boolean {
  return error.status === 401 || error.status === 403
}
import { mapAuthError, mapDataError, mapFunctionError, mapSignUpError } from './errorMapping.ts'

const SIGNED_OUT: SessionData = {
  signedIn: false,
  loadFailed: false,
  email: null,
  currentLevel: null,
  verifiedFactors: [],
  recoveryCodesRemaining: null,
  hasCurrentConsent: null,
}

async function invokeFunction(
  supabase: AppSupabaseClient,
  name: string,
  body: Record<string, unknown>,
): Promise<Result<void>> {
  // O supabase-js tipa o erro como any; tratamos como unknown e estreitamos.
  const response = await supabase.functions.invoke<unknown>(name, { body })
  const error: unknown = response.error
  if (error === null) return ok(undefined)
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response
    const json: unknown = await response.json().catch(() => null)
    return fail(mapFunctionError(json))
  }
  return fail('network')
}

export function createSupabaseAuthGateway(supabase: AppSupabaseClient): AuthGateway {
  return {
    async loadSession() {
      const { data, error } = await supabase.auth.getSession()
      const session = data.session
      if (session === null) {
        // O token venceu e a renovação não chegou ao servidor: a sessão continua
        // guardada. Dizer "saiu" aqui apagaria o que está no aparelho (falha E).
        return isAuthRetryableFetchError(error)
          ? { ...SIGNED_OUT, signedIn: true, loadFailed: true }
          : SIGNED_OUT
      }

      const email = session.user.email ?? null
      const failed: SessionData = { ...SIGNED_OUT, signedIn: true, loadFailed: true, email }

      const [aal, factors] = await Promise.all([
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        supabase.auth.mfa.listFactors(),
      ])
      if (aal.error !== null) return isSessionGone(aal.error) ? SIGNED_OUT : failed
      if (factors.error !== null) return isSessionGone(factors.error) ? SIGNED_OUT : failed

      const currentLevel = aal.data.currentLevel === 'aal2' ? 'aal2' : 'aal1'
      const verifiedFactors = factors.data.totp.map((f) => ({ id: f.id, createdAt: f.created_at }))

      let recoveryCodesRemaining: number | null = null
      let hasCurrentConsent: boolean | null = null
      if (currentLevel === 'aal2') {
        const [remaining, consent] = await Promise.all([
          supabase.rpc('recovery_codes_remaining'),
          supabase
            .from('consents')
            .select('policy_version, granted')
            .eq('kind', 'privacy_policy')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ])
        // Sem estes dois números o app não sabe o próximo passo: é falha, não "carregando".
        if (remaining.error !== null || consent.error !== null) return failed
        recoveryCodesRemaining = remaining.data
        hasCurrentConsent =
          consent.data !== null &&
          consent.data.granted &&
          consent.data.policy_version === PRIVACY_POLICY_VERSION
      }

      return {
        signedIn: true,
        loadFailed: false,
        email,
        currentLevel,
        verifiedFactors,
        recoveryCodesRemaining,
        hasCurrentConsent,
      }
    },

    onAuthChange(listener) {
      const { data } = supabase.auth.onAuthStateChange((event) => {
        const change: AuthChange =
          event === 'SIGNED_IN'
            ? 'signed_in'
            : event === 'SIGNED_OUT'
              ? 'signed_out'
              : event === 'PASSWORD_RECOVERY'
                ? 'password_recovery'
                : 'other'
        // Fora do callback: chamar o Auth dentro dele pode travar (aviso do supabase-js).
        setTimeout(() => {
          listener(change)
        }, 0)
      })
      return () => {
        data.subscription.unsubscribe()
      }
    },

    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      return error === null ? ok(undefined) : fail(mapAuthError(error))
    },

    async signUp(email, password) {
      // O aceite da política não vai no cadastro: é gravado em consents no
      // primeiro acesso com 2FA, na hora do clique (tela AcceptPolicy).
      const { error } = await supabase.auth.signUp({ email, password })
      return error === null ? ok(undefined) : fail(mapSignUpError(error))
    },

    async resendConfirmation(email) {
      const { error } = await supabase.auth.resend({ type: 'signup', email })
      return error === null ? ok(undefined) : fail(mapAuthError(error))
    },

    async confirmEmailLink(tokenHash: string, type: EmailLinkType) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      return error === null ? ok(undefined) : fail(mapAuthError(error))
    },

    async requestPasswordReset(email) {
      const { error } = await supabase.auth.resetPasswordForEmail(email)
      // Só erro de limite ou de rede aparece; "e-mail não existe" nunca.
      if (error === null) return ok(undefined)
      const code = mapAuthError(error)
      return code === 'rate_limited' || code === 'network' ? fail(code) : ok(undefined)
    },

    async updatePassword(password) {
      const { error } = await supabase.auth.updateUser({ password })
      return error === null ? ok(undefined) : fail(mapAuthError(error))
    },

    async signOut(scope) {
      if (scope === 'global') {
        // auth.signOut('global') trata 401, 403 e 404 como "já saiu", e aí nada foi
        // encerrado nos outros aparelhos. Aqui só vale a confirmação do servidor.
        const { data, error: noSession } = await supabase.auth.getSession()
        if (data.session === null)
          return fail(noSession === null ? 'insufficient_aal' : mapAuthError(noSession))
        const { error } = await supabase.auth.admin.signOut(data.session.access_token, 'global')
        if (error !== null) return fail(mapAuthError(error))
      }
      await supabase.auth.signOut({ scope: 'local' })
      return ok(undefined)
    },

    async enrollTotp() {
      // Remove tentativas de cadastro do 2FA que ficaram pela metade.
      const existing = await supabase.auth.mfa.listFactors()
      if (existing.error !== null) return fail(mapAuthError(existing.error))
      for (const factor of existing.data.all) {
        if (factor.factor_type === 'totp' && factor.status === 'unverified') {
          await supabase.auth.mfa.unenroll({ factorId: factor.id })
        }
      }

      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' })
      if (error !== null) return fail(mapAuthError(error))
      return ok({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
        uri: data.totp.uri,
      })
    },

    async verifyEnrollment(factorId, code) {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
      return error === null ? ok(undefined) : fail(mapAuthError(error))
    },

    async verifyTotp(code) {
      const factors = await supabase.auth.mfa.listFactors()
      if (factors.error !== null) return fail(mapAuthError(factors.error))
      const factor = factors.data.totp[0]
      if (factor === undefined) return fail('insufficient_aal')
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
      return error === null ? ok(undefined) : fail(mapAuthError(error))
    },

    async useRecoveryCode(code) {
      const result = await invokeFunction(supabase, 'mfa-recovery', { code })
      // O fator saiu no servidor: renova a sessão para o token refletir isso.
      if (result.ok) await supabase.auth.refreshSession()
      return result
    },

    async regenerateRecoveryCodes() {
      const { data, error } = await supabase.rpc('regenerate_recovery_codes')
      return error === null ? ok(data) : fail(mapDataError(error))
    },

    async confirmRecoveryCodes() {
      const { error } = await supabase.rpc('confirm_recovery_codes')
      return error === null ? ok(undefined) : fail(mapDataError(error))
    },

    async recordConsent(policyVersion, granted) {
      const { error } = await supabase
        .from('consents')
        .insert({ kind: 'privacy_policy', policy_version: policyVersion, granted })
      return error === null ? ok(undefined) : fail(mapDataError(error))
    },

    async exportData() {
      const { data, error } = await supabase.rpc('export_my_data')
      return error === null ? ok(data as unknown) : fail(mapDataError(error))
    },

    async deleteAccount(email) {
      const result = await invokeFunction(supabase, 'account-delete', { email })
      if (result.ok) await supabase.auth.signOut({ scope: 'local' })
      return result
    },

    async listSecurityEvents() {
      const { data, error } = await supabase
        .from('security_events')
        .select('id, event, created_at')
        .order('created_at', { ascending: false })
        .limit(50)
      if (error !== null) return fail(mapDataError(error))
      return ok(data.map((e) => ({ id: e.id, event: e.event, createdAt: e.created_at })))
    },
  }
}
