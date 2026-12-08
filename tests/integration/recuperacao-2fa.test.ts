/**
 * Recuperação do 2FA por código (Edge Function mfa-recovery) e senha esquecida.
 */
import { describe, expect, it } from 'vitest'

import {
  confirmationLink,
  createReadyUser,
  env,
  newClient,
  PASSWORD,
  verifyTotp,
  waitForEmails,
} from './support.ts'

async function callRecovery(
  accessToken: string,
  code: string,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${env.url}/functions/v1/mfa-recovery`, {
    method: 'POST',
    headers: {
      apikey: env.publishableKey,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code }),
  })
  return { status: res.status, body: await res.json() }
}

describe('recuperação do 2FA', () => {
  it('código de recuperação remove o TOTP uma vez só', async () => {
    const user = await createReadyUser('recupera')
    const codes = await user.client.rpc('regenerate_recovery_codes')
    if (codes.data === null) throw new Error(`lote não gerado: ${codes.error.message}`)
    const code = codes.data[0] ?? ''
    const another = codes.data[1] ?? ''

    // Lote ainda não confirmado não vale.
    const early = newClient()
    const earlyLogin = await early.auth.signInWithPassword({
      email: user.email,
      password: PASSWORD,
    })
    const earlyToken = earlyLogin.data.session?.access_token ?? ''
    expect((await callRecovery(earlyToken, code)).status).toBe(400)
    await user.client.rpc('confirm_recovery_codes')

    // Perdeu o celular: entra só com a senha (aal1).
    const lost = newClient()
    const login = await lost.auth.signInWithPassword({ email: user.email, password: PASSWORD })
    const token = login.data.session?.access_token ?? ''

    const wrong = await callRecovery(token, 'ZZZZ-ZZZZ-ZZZZ')
    expect(wrong).toEqual({ status: 400, body: { error: { code: 'invalid_code' } } })

    const ok = await callRecovery(token, code.toLowerCase())
    expect(ok).toEqual({ status: 200, body: { ok: true } })

    const factors = await lost.auth.mfa.listFactors()
    expect(factors.data?.totp).toEqual([])

    const reuse = await callRecovery(token, code)
    expect(reuse.status).toBe(400)

    // O resto do lote também morreu.
    const rest = await callRecovery(token, another)
    expect(rest.status).toBe(400)

    // Ativar o 2FA de novo dispara o aviso por e-mail (o da remoção não sai pela API admin).
    const enroll = await lost.auth.mfa.enroll({ factorType: 'totp' })
    expect(enroll.error).toBeNull()
    if (enroll.data === null) return
    await verifyTotp(lost, enroll.data.id, enroll.data.totp.secret)
    expect(await waitForEmails(user.email, '2FA ativado', 2)).toBe(2)
    expect((await lost.rpc('recovery_codes_remaining')).data).toBe(0)
  })

  it('sem login, a função recusa', async () => {
    const res = await fetch(`${env.url}/functions/v1/mfa-recovery`, {
      method: 'POST',
      headers: { apikey: env.publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'ABCD-2345-EFGH' }),
    })
    expect(res.status).toBe(401)
  })

  it('senha esquecida: link de recuperação dá aal1 e a troca exige o TOTP', async () => {
    const user = await createReadyUser('esqueci')
    const client = newClient()
    const reset = await client.auth.resetPasswordForEmail(user.email)
    expect(reset.error).toBeNull()

    const link = await confirmationLink(user.email, 'Trocar a senha')
    expect(link.type).toBe('recovery')
    const verified = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: 'recovery' })
    expect(verified.error).toBeNull()

    const before = await client.auth.updateUser({ password: 'Senha-Nova-Forte-2026' }) // gitleaks:allow
    expect(before.error?.code).toBe('insufficient_aal')

    await verifyTotp(client, user.factorId, user.secret)
    const after = await client.auth.updateUser({ password: 'Senha-Nova-Forte-2026' }) // gitleaks:allow
    expect(after.error).toBeNull()
  })
})
