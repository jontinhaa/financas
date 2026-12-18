import { describe, expect, it } from 'vitest'

import { mapConnectRpcError, mapOAuthError } from './supabaseConnectGateway.ts'

describe('mapOAuthError', () => {
  it('pedido inexistente ou já decidido vira "venceu"', () => {
    expect(mapOAuthError({ status: 404, code: 'oauth_authorization_not_found' })).toBe('expired')
    expect(mapOAuthError({ status: 400 })).toBe('expired')
  })

  it('rede, limite e erro do servidor', () => {
    expect(mapOAuthError({ name: 'AuthRetryableFetchError' })).toBe('network')
    expect(mapOAuthError({ status: 0 })).toBe('network')
    expect(mapOAuthError({ status: 429 })).toBe('rate_limited')
    expect(mapOAuthError({ status: 500 })).toBe('unknown')
  })
})

describe('mapConnectRpcError', () => {
  it('traduz os códigos do mcp_grant', () => {
    expect(mapConnectRpcError({ code: '28000' })).toBe('reauth_required')
    expect(mapConnectRpcError({ code: '42501' })).toBe('insufficient_aal')
    expect(mapConnectRpcError({ code: 'P0002' })).toBe('unknown_client')
    expect(mapConnectRpcError({ code: '54000' })).toBe('rate_limited')
    expect(mapConnectRpcError({ code: '' })).toBe('network')
    expect(mapConnectRpcError({})).toBe('network')
    expect(mapConnectRpcError({ code: 'XX000' })).toBe('unknown')
  })
})
