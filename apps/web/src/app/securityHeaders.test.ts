/**
 * Cabeçalhos de segurança servidos pela Vercel (ADR 0013). A sessão do
 * Supabase fica no localStorage: um script injetado leria o token. A CSP é a
 * barreira contra isso, então este teste falha se alguém afrouxar a política.
 */
import { describe, expect, it } from 'vitest'

import config from '../../vercel.json'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'

const allPaths = config.headers.find((h) => h.source === '/(.*)')
const header = (key: string) => allPaths?.headers.find((h) => h.key === key)?.value ?? ''

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter((tokens) => tokens[0] !== undefined && tokens[0] !== '')
      .map(([name = '', ...values]) => [name, values]),
  )
}

describe('CSP', () => {
  const csp = directives(header('Content-Security-Policy'))

  it('só roda script do próprio app: nada inline, nada de eval, nada de fora', () => {
    expect(csp.get('script-src')).toEqual(["'self'"])
    expect(csp.get('default-src')).toEqual(["'self'"])
  })

  it('só conversa com o próprio app e com o Supabase', () => {
    // No repositório público vale qualquer projeto *.supabase.co; numa
    // instância própria, o ideal é o host exato do projeto (instancia-propria.md).
    const [self, supabase, ...rest] = csp.get('connect-src') ?? []
    expect(self).toBe("'self'")
    // https e um host só: o curinga do Supabase ou um endereço exato. Nada de "*" solto.
    expect(supabase).toMatch(/^https:\/\/(\*\.supabase\.co|[a-z0-9-]+(\.[a-z0-9-]+)+)$/)
    expect(rest).toEqual([])
  })

  it('não deixa embutir o app em outro site nem trocar a base dos links', () => {
    expect(csp.get('frame-ancestors')).toEqual(["'none'"])
    expect(csp.get('base-uri')).toEqual(["'none'"])
    expect(csp.get('object-src')).toEqual(["'none'"])
    expect(csp.get('form-action')).toEqual(["'self'"])
  })

  it('imagem só do app ou data: (o QR do 2FA)', () => {
    expect(csp.get('img-src')).toEqual(["'self'", 'data:'])
  })
})

describe('outros cabeçalhos', () => {
  it.each([
    ['Strict-Transport-Security', /max-age=\d{8,}/],
    ['X-Content-Type-Options', /^nosniff$/],
    ['X-Frame-Options', /^DENY$/],
    ['Referrer-Policy', /^no-referrer$/],
    ['Permissions-Policy', /camera=\(\)/],
  ])('%s', (key, value) => {
    expect(header(key)).toMatch(value)
  })

  it('o service worker nunca fica preso em cache', () => {
    const sw = config.headers.find((h) => h.source === '/sw.js')
    expect(sw?.headers).toContainEqual({ key: 'Cache-Control', value: 'no-cache' })
  })
})

describe('tela de consentimento do conector do Claude (fatia 19)', () => {
  // A aprovação dá acesso aos dados: num iframe de outro site, um clique
  // enganado (clickjacking) aprovaria o conector. Nenhuma regra pode afrouxar
  // o frame-ancestors 'none' nem o X-Frame-Options DENY nesse caminho.
  const rulesFor = (path: string) =>
    config.headers.filter((rule) =>
      new RegExp(`^${rule.source.replace(/\(\.\*\)/g, '.*')}$`).test(path),
    )

  it('/oauth/consent recebe a CSP geral, sem exceção', () => {
    const rules = rulesFor(PATHS.oauthConsent)
    expect(rules.map((rule) => rule.source)).toEqual(['/(.*)'])
    const csp = directives(header('Content-Security-Policy'))
    expect(csp.get('frame-ancestors')).toEqual(["'none'"])
    expect(header('X-Frame-Options')).toBe('DENY')
  })
})
