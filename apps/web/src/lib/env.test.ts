import { describe, expect, it } from 'vitest'

import { readEnv, readPrivacyContact, readTelegramBotUsername } from './env.ts'

describe('variáveis do app', () => {
  it('sem URL ou chave do Supabase, avisa onde configurar', () => {
    expect(() => readEnv({})).toThrow('.env na raiz do repositório')
  })

  it('aceita URL http(s) e chave; recusa URL de outro protocolo e chave curta', () => {
    const key = 'sb_publishable_0123456789abcdef'
    expect(
      readEnv({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: key }),
    ).toEqual({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: key })
    expect(() =>
      readEnv({ VITE_SUPABASE_URL: 'javascript:alert(1)', VITE_SUPABASE_PUBLISHABLE_KEY: key }),
    ).toThrow()
    expect(() =>
      readEnv({
        VITE_SUPABASE_URL: 'https://abc.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'curta',
      }),
    ).toThrow()
  })

  it('recusa a chave secreta do Supabase, que ignora a RLS', () => {
    const url = 'https://abc.supabase.co'
    const jwt = (role: string) =>
      [
        'eyJhbGciOiJIUzI1NiJ9',
        btoa(JSON.stringify({ role })).replace(/=+$/, ''),
        'assinatura',
      ].join('.')
    expect(() =>
      readEnv({
        VITE_SUPABASE_URL: url,
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_0123456789abcdef',
      }),
    ).toThrow('chave secreta')
    expect(() =>
      readEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: jwt('service_role') }),
    ).toThrow('chave secreta')
    // A anon antiga (JWT com role anon) continua valendo.
    expect(
      readEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: jwt('anon') })
        .VITE_SUPABASE_PUBLISHABLE_KEY,
    ).toBe(jwt('anon'))
  })

  it('contato da política: só e-mail válido, senão null', () => {
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: 'dono@exemplo.test' })).toBe(
      'dono@exemplo.test',
    )
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: '' })).toBeNull()
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: 'não é e-mail' })).toBeNull()
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: 'a@b' })).toBeNull()
    expect(readPrivacyContact({ VITE_PRIVACY_CONTACT: 42 })).toBeNull()
    expect(readPrivacyContact({})).toBeNull()
  })

  it('nome do bot do Telegram: com ou sem @, só no formato do Telegram', () => {
    const read = (value: unknown) => readTelegramBotUsername({ VITE_TELEGRAM_BOT_USERNAME: value })
    expect(read('financas_bot')).toBe('financas_bot')
    expect(read(' @financas_bot ')).toBe('financas_bot')
    expect(read('bot')).toBeNull()
    expect(read('meu bot')).toBeNull()
    expect(read('evil.com/x?')).toBeNull()
    expect(read(42)).toBeNull()
    expect(readTelegramBotUsername({})).toBeNull()
  })
})
