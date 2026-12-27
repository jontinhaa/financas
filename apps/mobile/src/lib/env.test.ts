import { parseEnv } from './env.ts'

const KEY = 'sb_publishable_abcdefghijklmnop'

describe('configuração do APK', () => {
  it('lê o servidor e o site', () => {
    expect(
      parseEnv(
        {
          supabaseUrl: 'https://x.exemplo.co',
          supabaseKey: KEY,
          webUrl: 'https://y.exemplo',
          telegramBot: '@fin4n_exemplo_bot',
        },
        '1.0.0',
      ),
    ).toEqual({
      supabase: { url: 'https://x.exemplo.co', key: KEY },
      webUrl: 'https://y.exemplo',
      telegramBot: 'fin4n_exemplo_bot',
      demo: false,
      version: '1.0.0',
      build: 0,
    })
  })

  it('sem endereço, sem chave ou sem https, não há servidor', () => {
    expect(parseEnv({}, '1').supabase).toBeNull()
    expect(
      parseEnv({ supabaseUrl: 'http://x.exemplo.co', supabaseKey: KEY }, '1').supabase,
    ).toBeNull()
    expect(parseEnv({ supabaseUrl: 'https://x.exemplo.co' }, '1').supabase).toBeNull()
    // O nome vira endereço: nada que não seja nome de bot entra nele.
    expect(parseEnv({ telegramBot: 'x.exemplo/abc' }, '1').telegramBot).toBeNull()
  })

  it('recusa a chave secreta', () => {
    expect(() =>
      parseEnv(
        { supabaseUrl: 'https://x.exemplo.co', supabaseKey: 'sb_secret_inventada_para_teste' },
        '1',
      ),
    ).toThrow(/chave secreta/)
  })
})
