/**
 * As conexões que a pessoa já aprovou, sobre o supabase-js: ver e cortar. O site e o app
 * usam o mesmo; aprovar um pedido novo continua no site, porque acontece no navegador.
 */
import type { AppSupabaseClient } from '../../lib/supabaseTypes.ts'
import {
  connectFail,
  connectOk,
  type ConnectErrorCode,
  type Connection,
  type ConnectionsGateway,
} from './connectGateway.ts'

interface AuthLikeError {
  status?: number | undefined
  code?: string | undefined
  name?: string | undefined
}

/** Erro do servidor OAuth do Auth (pedido, aprovar, negar, revogar). */
export function mapOAuthError(error: AuthLikeError): ConnectErrorCode {
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return 'network'
  if (error.status === 429) return 'rate_limited'
  if (error.code === 'oauth_authorization_not_found') return 'expired'
  // Pedido já decidido, vencido ou de outra sessão: para a pessoa, venceu.
  if (error.status !== undefined && error.status >= 400 && error.status < 500) return 'expired'
  return 'unknown'
}

/** Erro das RPCs do conector (PostgREST). */
export function mapConnectRpcError(error: { code?: string | undefined }): ConnectErrorCode {
  switch (error.code) {
    // O supabase-js devolve código vazio quando a requisição nem chegou.
    case '':
    case undefined:
      return 'network'
    case '28000':
      return 'reauth_required'
    case '42501':
      return 'insufficient_aal'
    case 'P0002':
      return 'unknown_client'
    case '54000':
    case 'PT429':
      return 'rate_limited'
    default:
      return 'unknown'
  }
}

export function createSupabaseConnections(
  supabase: AppSupabaseClient,
  supabaseUrl: string,
): ConnectionsGateway {
  return {
    connectorUrl: `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/mcp`,

    async revoke(clientId) {
      const { data, error } = await supabase.rpc('mcp_revoke', { p_client_id: clientId })
      return error === null ? connectOk(data) : connectFail(mapConnectRpcError(error))
    },

    async forgetConsent(clientId) {
      const { error } = await supabase.auth.oauth.revokeGrant({ clientId })
      return error === null ? connectOk(undefined) : connectFail(mapOAuthError(error))
    },

    async listConnections() {
      const [ours, auth] = await Promise.all([
        supabase.rpc('mcp_grants_list'),
        supabase.auth.oauth.listGrants(),
      ])
      if (ours.error !== null) return connectFail(mapConnectRpcError(ours.error))
      // O nome é enfeite: se o Auth falhar, a lista sai sem ele.
      const names = new Map<string, string>()
      if (auth.error === null) {
        for (const grant of auth.data) names.set(grant.client.id, grant.client.name)
      }
      return connectOk(
        ours.data.map((row): Connection => ({
          clientId: row.client_id,
          name: names.get(row.client_id) ?? null,
          approvedAt: row.approved_at,
        })),
      )
    },
  }
}
