import { describe, expect, it } from 'vitest'

import { login, type LoginPrompts } from './login.ts'
import type { FinancasClient } from './supabaseStore.ts'

interface FakeAuth {
  signInError?: { status: number } | null
  factors?: { id: string; status: string }[]
  goodCode?: string
  calls: string[]
}

function fakeClient(auth: FakeAuth): FinancasClient {
  let level = 'aal1'
  const client = {
    auth: {
      signInWithPassword: () => {
        auth.calls.push('signIn')
        return Promise.resolve({ error: auth.signInError ?? null })
      },
      signOut: () => {
        auth.calls.push('signOut')
        return Promise.resolve({ error: null })
      },
      mfa: {
        listFactors: () =>
          Promise.resolve({
            error: null,
            data: { all: (auth.factors ?? []).map((f) => ({ ...f, factor_type: 'totp' })) },
          }),
        challengeAndVerify: ({ code }: { code: string }) => {
          auth.calls.push(`verify ${code}`)
          if (code === auth.goodCode) level = 'aal2'
          return Promise.resolve({ error: code === auth.goodCode ? null : { status: 422 } })
        },
        getAuthenticatorAssuranceLevel: () =>
          Promise.resolve({ error: null, data: { currentLevel: level } }),
      },
    },
  }
  return client as unknown as FinancasClient
}

function prompts(codes: string[], said: string[] = []): LoginPrompts {
  return {
    email: () => Promise.resolve(' ana@exemplo.test '),
    password: () => Promise.resolve('senha-inventada'),
    code: () => Promise.resolve(codes.shift() ?? ''),
    say: (m) => said.push(m),
  }
}

const verified = [{ id: 'f1', status: 'verified' }]

describe('login do MCP', () => {
  it('senha + código certo = sessão aal2', async () => {
    const auth: FakeAuth = { factors: verified, goodCode: '123456', calls: [] }
    expect(await login(fakeClient(auth), prompts(['123 456']))).toEqual({ ok: true })
    expect(auth.calls).toEqual(['signIn', 'verify 123456'])
  })

  it('senha errada não chega ao 2FA', async () => {
    const auth: FakeAuth = { signInError: { status: 400 }, calls: [] }
    expect(await login(fakeClient(auth), prompts([]))).toEqual({
      ok: false,
      reason: 'wrong_credentials',
    })
  })

  it('sem rede', async () => {
    const auth: FakeAuth = { signInError: { status: 0 }, calls: [] }
    expect(await login(fakeClient(auth), prompts([]))).toEqual({ ok: false, reason: 'network' })
  })

  it('conta sem 2FA ativo: sai e avisa', async () => {
    const auth: FakeAuth = { factors: [{ id: 'f1', status: 'unverified' }], calls: [] }
    expect(await login(fakeClient(auth), prompts([]))).toEqual({ ok: false, reason: 'no_factor' })
    expect(auth.calls).toContain('signOut')
  })

  it('três códigos errados: não guarda sessão só de senha', async () => {
    const said: string[] = []
    const auth: FakeAuth = { factors: verified, goodCode: '999999', calls: [] }
    const result = await login(fakeClient(auth), prompts(['111111', 'abc', '222222'], said))
    expect(result).toEqual({ ok: false, reason: 'wrong_code' })
    expect(said).toEqual(['Código não confere. Tente o próximo.', 'O código tem 6 dígitos.'])
    expect(auth.calls.at(-1)).toBe('signOut')
  })

  it('erra uma vez e acerta na segunda', async () => {
    const auth: FakeAuth = { factors: verified, goodCode: '654321', calls: [] }
    expect(await login(fakeClient(auth), prompts(['000000', '654321']))).toEqual({ ok: true })
  })
})
