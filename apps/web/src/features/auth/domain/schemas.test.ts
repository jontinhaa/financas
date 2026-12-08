import { describe, expect, it } from 'vitest'

import { newPasswordSchema, recoveryCodeSchema, signUpSchema, totpCodeSchema } from './schemas.ts'

describe('schemas dos formulários', () => {
  it('cadastro exige e-mail válido e senha forte', () => {
    const result = signUpSchema.safeParse({ email: 'não é e-mail', password: 'fraca' })
    expect(result.success).toBe(false)
    const paths = result.error?.issues.map((i) => i.path[0])
    expect(paths).toContain('email')
    expect(paths).toContain('password')
  })

  it('código TOTP aceita espaços e exige 6 números', () => {
    expect(totpCodeSchema.parse({ code: '123 456' })).toEqual({ code: '123456' })
    expect(totpCodeSchema.safeParse({ code: '12345' }).success).toBe(false)
    expect(totpCodeSchema.safeParse({ code: 'abcdef' }).success).toBe(false)
  })

  it('código de recuperação é normalizado', () => {
    expect(recoveryCodeSchema.parse({ code: 'abcd-efgh-jk22' })).toEqual({ code: 'ABCDEFGHJK22' })
    expect(recoveryCodeSchema.safeParse({ code: '0000-0000-0000' }).success).toBe(false)
  })

  it('senha nova precisa ser repetida igual', () => {
    const password = 'Senha-Forte-2026' // gitleaks:allow
    expect(newPasswordSchema.safeParse({ password, confirm: `${password}x` }).success).toBe(false)
  })
})
