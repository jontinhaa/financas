import { describe, expect, it } from 'vitest'

import { mapAuthError, mapDataError, mapFunctionError, mapSignUpError } from './errorMapping.ts'

describe('mapeamento de erros', () => {
  it('traduz os códigos do Auth', () => {
    expect(mapAuthError({ code: 'invalid_credentials', status: 400 })).toBe('invalid_credentials')
    expect(mapAuthError({ code: 'otp_expired', status: 403 })).toBe('link_invalid')
    expect(mapAuthError({ code: 'mfa_verification_failed', status: 422 })).toBe('invalid_code')
    expect(mapAuthError({ code: 'over_request_rate_limit', status: 429 })).toBe('rate_limited')
  })

  it('reconhece falta de rede e limite sem código', () => {
    expect(mapAuthError({ name: 'AuthRetryableFetchError', status: 0 })).toBe('network')
    expect(mapAuthError({ status: 429 })).toBe('rate_limited')
    expect(mapAuthError({ code: 'algo_novo', status: 500 })).toBe('unknown')
  })

  it('cadastro recusado pelo hook vira cadastro fechado', () => {
    expect(mapSignUpError({ status: 403 })).toBe('signup_closed')
  })

  it('traduz erros do banco e das funções', () => {
    expect(mapDataError({ code: 'PT429' })).toBe('rate_limited')
    expect(mapDataError({ code: '42501' })).toBe('insufficient_aal')
    expect(mapFunctionError({ error: { code: 'reauth_required' } })).toBe('reauth_required')
    expect(mapFunctionError({ error: { code: 'email_mismatch' } })).toBe('email_mismatch')
    expect(mapFunctionError('lixo')).toBe('unknown')
    expect(mapFunctionError(null)).toBe('unknown')
  })
})
