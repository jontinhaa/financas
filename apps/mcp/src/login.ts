/**
 * Entrada no MCP, feita uma vez no terminal (pnpm mcp:entrar): e-mail, senha
 * e o código de 6 dígitos do app autenticador, como no app.
 *
 * Nem a senha nem o segredo do 2FA ficam gravados. Gravar os dois juntos
 * anularia o segundo fator: quem copiasse o arquivo teria tudo. Fica só a
 * sessão (refresh token), que vence (session.ts) e pode ser revogada com
 * pnpm mcp:sair.
 */
import type { FinancasClient } from './supabaseStore.ts'

export interface LoginPrompts {
  email: () => Promise<string>
  password: () => Promise<string>
  code: () => Promise<string>
  say: (message: string) => void
}

export type LoginResult =
  { ok: true } | { ok: false; reason: 'wrong_credentials' | 'no_factor' | 'wrong_code' | 'network' }

export const MAX_CODE_TRIES = 3

const CODE = /^\d{6}$/

export const LOGIN_MESSAGES: Record<Exclude<LoginResult, { ok: true }>['reason'], string> = {
  wrong_credentials: 'E-mail ou senha não conferem (ou o e-mail ainda não foi confirmado).',
  no_factor: 'Essa conta ainda não tem o 2FA ativo. Ative no app e rode de novo.',
  wrong_code: 'O código não conferiu. Rode de novo e use o código mais recente do autenticador.',
  network: 'Não consegui falar com o Supabase. Confira a internet e o endereço do projeto.',
}

function isNetworkError(error: { status?: number | undefined } | null): boolean {
  return error !== null && (error.status === undefined || error.status === 0 || error.status >= 500)
}

export async function login(client: FinancasClient, prompts: LoginPrompts): Promise<LoginResult> {
  const email = (await prompts.email()).trim()
  const password = await prompts.password()

  const signIn = await client.auth.signInWithPassword({ email, password })
  if (signIn.error !== null) {
    return { ok: false, reason: isNetworkError(signIn.error) ? 'network' : 'wrong_credentials' }
  }

  const factors = await client.auth.mfa.listFactors()
  const factor =
    factors.error === null
      ? factors.data.all.find((f) => f.factor_type === 'totp' && f.status === 'verified')
      : undefined
  if (factor === undefined) {
    await client.auth.signOut({ scope: 'local' })
    return {
      ok: false,
      reason: factors.error !== null && isNetworkError(factors.error) ? 'network' : 'no_factor',
    }
  }

  for (let attempt = 1; attempt <= MAX_CODE_TRIES; attempt++) {
    const code = (await prompts.code()).replace(/\s/g, '')
    if (!CODE.test(code)) {
      prompts.say('O código tem 6 dígitos.')
      continue
    }
    const verified = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
    if (verified.error === null) {
      const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal.error === null && aal.data.currentLevel === 'aal2') return { ok: true }
      break
    }
    if (isNetworkError(verified.error)) {
      await client.auth.signOut({ scope: 'local' })
      return { ok: false, reason: 'network' }
    }
    if (attempt < MAX_CODE_TRIES) prompts.say('Código não confere. Tente o próximo.')
  }
  // Sessão só de senha não serve para nada aqui: não fica gravada.
  await client.auth.signOut({ scope: 'local' })
  return { ok: false, reason: 'wrong_code' }
}
