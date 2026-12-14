import { describe, expect, it } from 'vitest'

import {
  checkPublishableKey,
  checkSupabaseUrl,
  DEFAULT_SESSION_DAYS,
  sessionDays,
  sessionExpired,
} from './session.ts'

const jwt = (payload: object) =>
  ['eyJhbGciOiJIUzI1NiJ9', btoa(JSON.stringify(payload)).replace(/=+$/, ''), 'assinatura'].join('.')

describe('validade da sessão', () => {
  const now = new Date('2026-12-14T12:00:00Z')

  it('vale dentro do prazo e vence depois', () => {
    expect(sessionExpired('2026-12-01T12:00:00Z', now, 30)).toBe(false)
    expect(sessionExpired('2026-11-01T12:00:00Z', now, 30)).toBe(true)
  })

  it('data estranha conta como vencida', () => {
    expect(sessionExpired('ontem', now, 30)).toBe(true)
    expect(sessionExpired('2027-01-01T00:00:00Z', now, 30)).toBe(true)
  })

  it('lê os dias da variável e cai no padrão se vier errado', () => {
    expect(sessionDays(undefined)).toBe(DEFAULT_SESSION_DAYS)
    expect(sessionDays('7')).toBe(7)
    expect(sessionDays('0')).toBe(DEFAULT_SESSION_DAYS)
    expect(sessionDays('999')).toBe(DEFAULT_SESSION_DAYS)
    expect(sessionDays('1.5')).toBe(DEFAULT_SESSION_DAYS)
  })
})

describe('chave do Supabase', () => {
  it('aceita a publishable e a anon', () => {
    expect(checkPublishableKey('sb_publishable_abcDEF123_x')).toBeNull() // gitleaks:allow (inventada)
    expect(checkPublishableKey(jwt({ role: 'anon' }))).toBeNull()
  })

  it('recusa a secreta e a service_role', () => {
    expect(checkPublishableKey('sb_secret_abc')).toBe('secret_key') // gitleaks:allow (inventada)
    expect(checkPublishableKey(jwt({ role: 'service_role' }))).toBe('service_role')
    expect(checkPublishableKey('qualquer coisa')).toBe('unknown_format')
  })

  it('endereço: https, ou http só no local', () => {
    expect(checkSupabaseUrl('https://exemplo.supabase.co')).toBe(true)
    expect(checkSupabaseUrl('http://127.0.0.1:54321')).toBe(true)
    expect(checkSupabaseUrl('http://exemplo.supabase.co')).toBe(false)
    expect(checkSupabaseUrl('https://user:senha@exemplo.supabase.co')).toBe(false)
    expect(checkSupabaseUrl('não é url')).toBe(false)
  })
})
