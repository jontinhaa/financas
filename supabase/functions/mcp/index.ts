import { z } from 'zod'

import { createSupabaseStore } from '../../../apps/mcp/src/supabaseStore.ts'
import { parseAllowedOrigins } from '../_shared/http.ts'
import { userClient, verifyToken } from '../_shared/supabase.ts'
import { telegramApiFromEnv } from '../_shared/telegramApi.ts'
import { createMcpHandler, parseClientIds, type ConnectNotifier } from './handler.ts'

const log = (message: string) => console.log(message)
const gateSchema = z.enum(['ok', 'no_grant', 'rate_limited'])
const chatSchema = z.number().int().nullable()

// Endereço público do projeto. Na nuvem é o próprio SUPABASE_URL; no local, o
// SUPABASE_URL de dentro do container não é alcançável de fora, então o
// MCP_PUBLIC_BASE_URL diz qual é (ex.: http://127.0.0.1:55421).
const base = (Deno.env.get('MCP_PUBLIC_BASE_URL') ?? Deno.env.get('SUPABASE_URL') ?? '').replace(
  /\/+$/,
  '',
)

const api = telegramApiFromEnv(log)
const notifier: ConnectNotifier | null =
  api === null
    ? null
    : {
        // Texto puro, sem parse_mode e sem prévia de link, como os avisos dos vigias.
        send: (chatId, text) =>
          api.call('sendMessage', {
            chat_id: chatId,
            text,
            link_preview_options: { is_disabled: true },
          }),
      }

Deno.serve(
  createMcpHandler({
    resourceUrl: `${base}/functions/v1/mcp`,
    authorizationServer: `${base}/auth/v1`,
    clientIds: parseClientIds(Deno.env.get('MCP_OAUTH_CLIENT_ID')),
    allowedOrigins: parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS')),
    verifyToken,
    async callGate(token) {
      const { data, error } = await userClient(token).rpc('mcp_call_gate')
      if (error !== null) throw new Error('mcp_call_gate falhou')
      return gateSchema.parse(data)
    },
    storeFor: (token) => createSupabaseStore(userClient(token)),
    async takeConnectNotice(token, clientId) {
      const { data, error } = await userClient(token).rpc('mcp_take_connect_notice', {
        p_client_id: clientId,
      })
      if (error !== null) throw new Error('mcp_take_connect_notice falhou')
      return chatSchema.parse(data)
    },
    notifier,
    now: () => new Date(),
    log,
  }),
)
