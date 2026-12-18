/**
 * Adaptador real da porta ConnectGateway, sobre o supabase-js.
 *
 * A segurança vive no servidor: o Auth confere o pedido, o banco exige aal2 e
 * TOTP recente no mcp_grant, e o portão das políticas decide o que o Claude lê.
 * Aqui só chamamos e traduzimos. Nada de token nem de id de pedido em log.
 */
import type { AppSupabaseClient } from '../../../lib/supabase.ts'
import { totpIsFresh } from '../domain/consent.ts'
import {
  connectFail,
  connectOk,
  type ConnectErrorCode,
  type ConnectGateway,
  type Connection,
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

/** O payload de um JWT, sem conferir assinatura (só para decidir a tela). */
function jwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1]
  if (part === undefined) return null
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')))
    return typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function createSupabaseConnectGateway(
  supabase: AppSupabaseClient,
  env: { supabaseUrl: string; publishableKey: string },
): ConnectGateway {
  const base = env.supabaseUrl.replace(/\/+$/, '')

  return {
    connectorUrl: `${base}/functions/v1/mcp`,

    async getAuthorization(id) {
      const details = await supabase.auth.oauth.getAuthorizationDetails(id)
      if (details.error !== null) return connectFail(mapOAuthError(details.error))
      const data = details.data
      if (!('redirect_url' in data)) {
        return connectOk({
          kind: 'consent',
          clientId: data.client.id,
          redirectUri: data.redirect_uri,
        })
      }
      // Aprovado sozinho: o Auth não diz o cliente; o banco diz, pelo pedido.
      const pending = await supabase.rpc('mcp_authorization_client', { p_authorization_id: id })
      if (pending.error !== null) return connectFail(mapConnectRpcError(pending.error))
      const row = pending.data[0]
      return connectOk({
        kind: 'ready',
        redirectUrl: data.redirect_url,
        clientId: row?.client_id ?? null,
        hasGrant: row?.has_grant ?? false,
      })
    },

    async totpIsFresh() {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (token === undefined) return false
      return totpIsFresh(jwtPayload(token)?.amr, Math.floor(Date.now() / 1000))
    },

    async grant(clientId) {
      const { error } = await supabase.rpc('mcp_grant', { p_client_id: clientId })
      return error === null ? connectOk(undefined) : connectFail(mapConnectRpcError(error))
    },

    async approve(id) {
      const { data, error } = await supabase.auth.oauth.approveAuthorization(id, {
        skipBrowserRedirect: true,
      })
      return error === null ? connectOk(data.redirect_url) : connectFail(mapOAuthError(error))
    },

    async deny(id) {
      const { data, error } = await supabase.auth.oauth.denyAuthorization(id, {
        skipBrowserRedirect: true,
      })
      return error === null ? connectOk(data.redirect_url) : connectFail(mapOAuthError(error))
    },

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

    leaveTo(url) {
      window.location.assign(url)
    },

    async notifyConnected(clientId) {
      // keepalive: o pedido segue mesmo com a página indo embora para o Claude.
      await supabase.auth
        .getSession()
        .then(async ({ data }) => {
          const token = data.session?.access_token
          if (token === undefined) return
          await fetch(`${base}/functions/v1/mcp/conectado`, {
            method: 'POST',
            keepalive: true,
            headers: {
              Authorization: `Bearer ${token}`,
              apikey: env.publishableKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ client_id: clientId }),
          })
        })
        .catch(() => {
          // O aviso é extra: a conexão vale do mesmo jeito.
        })
    },
  }
}
