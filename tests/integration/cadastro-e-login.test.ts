/**
 * Fluxo completo de cadastro e login, contra o Supabase local:
 * cadastro → e-mail → confirmação → aal1 (nada liberado) → 2FA → aal2.
 */
import { describe, expect, it } from 'vitest'

import { confirmationLink, newClient, PASSWORD, totp, uniqueEmail, verifyTotp } from './support.ts'

describe('cadastro e login com 2FA obrigatório', () => {
  it('recusa senha fraca no servidor (mesma regra do core)', async () => {
    const { error } = await newClient().auth.signUp({
      email: uniqueEmail('fraca'),
      password: 'curta123',
    })
    expect(error?.code).toBe('weak_password')
  })

  it('percorre o fluxo inteiro e só libera dados em aal2', async () => {
    const client = newClient()
    const email = uniqueEmail('fluxo')

    // 1. Cadastro: sem sessão até confirmar o e-mail.
    const signUp = await client.auth.signUp({ email, password: PASSWORD })
    expect(signUp.error).toBeNull()
    expect(signUp.data.session).toBeNull()

    // 2. Login antes de confirmar é recusado.
    const early = await newClient().auth.signInWithPassword({ email, password: PASSWORD })
    expect(early.error?.code).toBe('email_not_confirmed')

    // 3. Link do e-mail (token_hash) confirma e abre sessão aal1.
    const link = await confirmationLink(email, 'Confirme seu e-mail')
    expect(link.type).toBe('email')
    const verified = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: 'email' })
    expect(verified.error).toBeNull()

    const aal1 = await client.auth.mfa.getAuthenticatorAssuranceLevel()
    expect(aal1.data?.currentLevel).toBe('aal1')

    // 4. Em aal1 a RLS não libera nada, embora as categorias padrão existam.
    const hidden = await client.from('categories').select('id')
    expect(hidden.error).toBeNull()
    expect(hidden.data).toEqual([])

    // 5. Ativa o TOTP e verifica: sessão vira aal2 e os dados aparecem.
    const enroll = await client.auth.mfa.enroll({ factorType: 'totp' })
    expect(enroll.error).toBeNull()
    if (!enroll.data) throw new Error('sem dados do enroll')
    expect(enroll.data.totp.qr_code).toMatch(/^data:image\/svg\+xml/)
    await verifyTotp(client, enroll.data.id, enroll.data.totp.secret)

    const aal2 = await client.auth.mfa.getAuthenticatorAssuranceLevel()
    expect(aal2.data?.currentLevel).toBe('aal2')

    const visible = await client.from('categories').select('id')
    expect(visible.data).toHaveLength(15)

    // 6. Códigos de recuperação: 10, uma vez só em texto. Só valem depois de confirmar.
    const codes = await client.rpc('regenerate_recovery_codes')
    expect(codes.error).toBeNull()
    expect(codes.data).toHaveLength(10)
    expect((await client.rpc('recovery_codes_remaining')).data).toBe(0)
    expect((await client.rpc('confirm_recovery_codes')).data).toBe(10)
    expect((await client.rpc('recovery_codes_remaining')).data).toBe(10)

    // 7. Novo login: senha dá aal1 e pede o próximo nível (aal2).
    const second = newClient()
    const login = await second.auth.signInWithPassword({ email, password: PASSWORD })
    expect(login.error).toBeNull()
    const levels = await second.auth.mfa.getAuthenticatorAssuranceLevel()
    expect(levels.data).toMatchObject({ currentLevel: 'aal1', nextLevel: 'aal2' })

    // Só com a senha não dá para cadastrar outro app autenticador e virar aal2.
    const intruder = await second.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'outro' })
    expect(intruder.error?.code).toBe('insufficient_aal')

    // 8. Trocar a senha exige aal2 quando há fator ativo.
    const change = await second.auth.updateUser({ password: 'Outra-Senha-Forte-2026' }) // gitleaks:allow
    expect(change.error?.code).toBe('insufficient_aal')

    // 9. Código TOTP errado não passa; o certo passa.
    const factors = await second.auth.mfa.listFactors()
    const factorId = factors.data?.totp[0]?.id ?? ''
    const wrong = await second.auth.mfa.challengeAndVerify({ factorId, code: '000000' })
    expect(wrong.error).not.toBeNull()
    const right = await second.auth.mfa.challengeAndVerify({
      factorId,
      code: await totp(enroll.data.totp.secret),
    })
    expect(right.error).toBeNull()
  })

  it('login com senha errada devolve erro genérico (sem dizer se o e-mail existe)', async () => {
    const { error } = await newClient().auth.signInWithPassword({
      email: uniqueEmail('inexistente'),
      password: PASSWORD,
    })
    expect(error?.code).toBe('invalid_credentials')
  })
})
