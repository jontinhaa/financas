import { describe, expect, it } from 'vitest'

import { readEnv, readPrivacyContact } from './env.ts'

describe('variáveis do app', () => {
  it('sem URL ou chave do Supabase, avisa onde configurar', () => {
    expect(() => readEnv({})).toThrow('.env na raiz do repositório')
  })

  it('contato da política: só e-mail válido, senão null', () => {
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: 'dono@exemplo.test' })).toBe(
      'dono@exemplo.test',
    )
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: '' })).toBeNull()
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: 'não é e-mail' })).toBeNull()
    expect(readPrivacyContact({})).toBeNull()
  })
})
