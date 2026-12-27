/**
 * Adaptador real da porta ConnectGateway, sobre o supabase-js.
 *
 * A segurança vive no servidor: o Auth confere o pedido, o banco exige aal2 e
 * TOTP recente no mcp_grant, e o portão das políticas decide o que o Claude lê.
 * Aqui só chamamos e traduzimos. Nada de token nem de id de pedido em log.
 */
import type { AppSupabaseClient } from '../../../lib/supabase.ts'
import { totpIsFresh } from '@financas/app-data/connect/domain/consent.ts'
import {
  connectFail,
  connectOk,
  type ConnectGateway,
} from '@financas/app-data/connect/data/connectGateway.ts'
import {
  createSupabaseConnections,
  mapConnectRpcError,
  mapOAuthError,
} from '@financas/app-data/connect/data/supabaseConnections.ts'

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
    ...createSupabaseConnections(supabase, env.supabaseUrl),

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
