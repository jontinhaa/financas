import { describe, expect, it } from 'vitest'

import {
  deniedRedirect,
  isAuthorizationId,
  isTrustedRedirect,
  redirectHost,
  totpIsFresh,
  trustedAppFor,
} from './consent.ts'

describe('isTrustedRedirect', () => {
  it('aceita só https em claude.ai e claude.com', () => {
    expect(isTrustedRedirect('https://claude.ai/api/mcp/auth_callback?code=x')).toBe(true)
    expect(isTrustedRedirect('https://claude.com/api/mcp/auth_callback')).toBe(true)
  })

  it('recusa http, subdomínio parecido, outro domínio e lixo', () => {
    expect(isTrustedRedirect('http://claude.ai/api/mcp/auth_callback')).toBe(false)
    expect(isTrustedRedirect('https://claude.ai.golpe.test/callback')).toBe(false)
    expect(isTrustedRedirect('https://evil.claude.ai.test/')).toBe(false)
    expect(isTrustedRedirect('https://golpe.test/?u=https://claude.ai')).toBe(false)
    expect(isTrustedRedirect('javascript:alert(1)')).toBe(false)
    expect(isTrustedRedirect('nada')).toBe(false)
  })

  it('aceita o retorno do Muse, da Meta, só em https e no domínio exato', () => {
    expect(isTrustedRedirect('https://agent.meta.ai/api/hatch/oauth/callback?code=x')).toBe(true)
    expect(isTrustedRedirect('http://agent.meta.ai/api/hatch/oauth/callback')).toBe(false)
    expect(isTrustedRedirect('https://meta.ai/api/hatch/oauth/callback')).toBe(false)
    expect(isTrustedRedirect('https://golpe.agent.meta.ai/callback')).toBe(false)
    expect(isTrustedRedirect('https://agent.meta.ai.golpe.test/callback')).toBe(false)
    expect(isTrustedRedirect('https://agent.meta.ai@golpe.test/callback')).toBe(false)
    expect(isTrustedRedirect('https://agentmeta.ai/callback')).toBe(false)
  })

  it('não acha nada no protótipo de objeto', () => {
    expect(isTrustedRedirect('https://constructor/callback')).toBe(false)
    expect(isTrustedRedirect('https://__proto__/callback')).toBe(false)
  })

  it('trustedAppFor diz qual app e qual empresa recebem os dados', () => {
    expect(trustedAppFor('https://claude.ai/api/mcp/auth_callback')).toEqual({
      name: 'Claude',
      company: 'Anthropic',
    })
    expect(trustedAppFor('https://claude.com/api/mcp/auth_callback')?.name).toBe('Claude')
    expect(trustedAppFor('https://agent.meta.ai/api/hatch/oauth/callback')).toEqual({
      name: 'Muse',
      company: 'Meta',
    })
    expect(trustedAppFor('https://golpe.test/callback')).toBeNull()
  })

  it('redirectHost devolve o domínio para a tela de bloqueio', () => {
    expect(redirectHost('https://golpe.test/callback')).toBe('golpe.test')
    expect(redirectHost('ftp://golpe.test/')).toBeNull()
  })
})

describe('isAuthorizationId', () => {
  it('aceita o formato do Supabase', () => {
    expect(isAuthorizationId('3ydteivc756nsggdb5hcrws5ntinrmhb')).toBe(true)
  })

  it('recusa vazio, curto, com barra ou ponto', () => {
    expect(isAuthorizationId(null)).toBe(false)
    expect(isAuthorizationId('')).toBe(false)
    expect(isAuthorizationId('abc')).toBe(false)
    expect(isAuthorizationId('../../admin/users')).toBe(false)
    expect(isAuthorizationId('abcdefgh.ijk')).toBe(false)
    expect(isAuthorizationId('a'.repeat(129))).toBe(false)
  })
})

describe('deniedRedirect', () => {
  it('troca o código por access_denied e mantém o state', () => {
    const url = deniedRedirect('https://claude.ai/api/mcp/auth_callback?code=segredo&state=abc')
    expect(url).toBe('https://claude.ai/api/mcp/auth_callback?error=access_denied&state=abc')
    expect(url).not.toContain('segredo')
  })

  it('sem state, só o erro', () => {
    expect(deniedRedirect('https://claude.ai/api/mcp/auth_callback?code=x')).toBe(
      'https://claude.ai/api/mcp/auth_callback?error=access_denied',
    )
  })

  it('vale para o Muse também', () => {
    expect(deniedRedirect('https://agent.meta.ai/api/hatch/oauth/callback?code=x&state=s')).toBe(
      'https://agent.meta.ai/api/hatch/oauth/callback?error=access_denied&state=s',
    )
  })

  it('endereço que não é do Claude: null', () => {
    expect(deniedRedirect('https://golpe.test/callback?code=x&state=y')).toBeNull()
  })
})

describe('totpIsFresh', () => {
  const now = 1_800_000_000

  it('TOTP de agora há pouco vale', () => {
    const amr = [
      { method: 'password', timestamp: now - 3600 },
      { method: 'totp', timestamp: now - 60 },
    ]
    expect(totpIsFresh(amr, now)).toBe(true)
  })

  it('TOTP com mais de 4,5 minutos não vale (o banco corta em 5)', () => {
    expect(totpIsFresh([{ method: 'totp', timestamp: now - 271 }], now)).toBe(false)
  })

  it('sem TOTP ou amr ilegível: não vale', () => {
    expect(totpIsFresh([{ method: 'password', timestamp: now }], now)).toBe(false)
    expect(totpIsFresh(undefined, now)).toBe(false)
    expect(totpIsFresh(['totp'], now)).toBe(false)
    expect(totpIsFresh([{ method: 'totp', timestamp: '1' }], now)).toBe(false)
  })
})
