/**
 * MCP remoto (fatia 19, ADR 0030): o Fin4n como conector do Claude, no
 * celular, na web e no Claude Code, e do Muse, o agente da Meta (ADR 0031). As mesmas 7 ferramentas do MCP local
 * (apps/mcp), agora por HTTP.
 *
 * Streamable HTTP sem estado: cada POST traz uma mensagem JSON-RPC e volta
 * uma resposta JSON. Não há SSE nem sessão de protocolo; quem guarda o que
 * precisa durar (a prévia de exclusão) é o banco.
 *
 * Quem entra:
 *   - o token tem que vir do servidor OAuth do Supabase para um dos clientes
 *     liberados (client_id na lista MCP_OAUTH_CLIENT_ID); a sessão comum do PWA é
 *     recusada, e o gateway não confere o JWT (verify_jwt: false) para o 401
 *     sair com o endereço de descoberta do OAuth;
 *   - a cada pedido, o banco confere a concessão e o limite de 60 por minuto
 *     (mcp_call_gate); sem concessão, 401 e o Claude refaz a autorização;
 *   - os dados saem com o token da própria pessoa: a RLS e o portão do banco
 *     decidem. Esta função nunca usa a chave de serviço.
 *
 * Rota extra, para o PWA: POST /conectado, logo depois de aprovar, manda o
 * aviso de conexão para o Telegram da pessoa (uma vez por aprovação).
 */
import { z } from 'zod'

import { handleMessage, parseErrorResponse } from '../../../apps/mcp/src/protocol.ts'
import type { FinancasStore } from '../../../apps/mcp/src/store.ts'
import { TOOLS } from '../../../apps/mcp/src/tools.ts'
import { bearerToken, type Claims } from '../_shared/auth.ts'
import { corsHeaders, errorResponse, jsonResponse, readJson } from '../_shared/http.ts'
import { sha256Hex } from '../_shared/sha256.ts'

export type CallGate = 'ok' | 'no_grant' | 'rate_limited'

export interface ConnectNotifier {
  send(chatId: number, text: string): Promise<boolean>
}

export interface McpDeps {
  /** Endereço público desta função (o "resource" do OAuth). */
  resourceUrl: string
  /** Servidor OAuth do projeto (`<projeto>/auth/v1`). */
  authorizationServer: string
  /**
   * Os clientes OAuth liberados (Claude e Muse), de MCP_OAUTH_CLIENT_ID.
   * Lista vazia: a função não abre.
   */
  clientIds: readonly string[]
  /** Origens do PWA, só para a rota /conectado. */
  allowedOrigins: readonly string[]
  verifyToken(token: string): Promise<Claims | null>
  /** Concessão ativa + limite por minuto, conferidos pelo banco com o token do Claude. */
  callGate(token: string): Promise<CallGate>
  /** A porta de dados com o token do Claude (RLS + portão do banco). */
  storeFor(token: string): FinancasStore
  /** Chat do Telegram a avisar, uma vez por aprovação; null = nada a avisar. */
  takeConnectNotice(token: string, clientId: string): Promise<number | null>
  notifier: ConnectNotifier | null
  now(): Date
  log(message: string): void
}

/** Uma mensagem JSON-RPC é pequena; 64 KB é folga para qualquer ferramenta. */
export const MAX_BODY_BYTES = 65_536

/** Quem pode chamar com Origin (proteção contra DNS rebinding, spec do MCP). */
export const MCP_ORIGINS: readonly string[] = [
  'https://claude.ai',
  'https://claude.com',
  'https://agent.meta.ai',
]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * MCP_OAUTH_CLIENT_ID com um ou mais client IDs separados por vírgula (o do
 * Claude e o do Muse). Só UUID entra; espaço e item vazio saem. Um ID só,
 * como antes do ADR 0031, continua valendo.
 */
export function parseClientIds(raw: string | undefined): string[] {
  if (raw === undefined) return []
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => UUID.test(item))
}

export const METADATA_PATH = '/.well-known/oauth-protected-resource'

const connectedBodySchema = z.strictObject({ client_id: z.uuid() })

const TIME = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Belem',
  hour: '2-digit',
  minute: '2-digit',
})

/**
 * Texto do aviso de conexão. Não diz qual app: a função só sabe o client_id,
 * e o nome que o cliente dá a si mesmo não é prova de nada (ADR 0030 e 0031).
 */
export function connectNoticeText(now: Date): string {
  return [
    `🔌 Um app de IA ganhou acesso ao Fin4n às ${TIME.format(now)}: ele lê e lança como você.`,
    'Foi você? Confira qual em Ajustes › Apps conectados. Se não foi, corte lá e troque a senha.',
  ].join('\n')
}

/** O pedaço do caminho depois de /mcp ('' = o próprio MCP). */
function subPath(url: string): string {
  const { pathname } = new URL(url)
  const match = /\/mcp(\/.*)?$/.exec(pathname)
  // Se o runtime já tirou o nome da função do caminho, ele chega sem o /mcp.
  if (match === null) return pathname === '/' ? '' : pathname
  const rest = match[1] ?? ''
  return rest === '/' ? '' : rest
}

function baseHeaders(): Headers {
  return new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  const headers = baseHeaders()
  headers.set('Content-Type', 'application/json; charset=utf-8')
  for (const [key, value] of Object.entries(extra)) headers.set(key, value)
  return new Response(JSON.stringify(body), { status, headers })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Nome para o log: só método e nome de ferramenta conhecida, nunca argumento. */
function describe(message: unknown): string {
  if (!isRecord(message) || typeof message.method !== 'string') return 'inválida'
  const method = message.method.slice(0, 40)
  if (method !== 'tools/call') return method
  const name = isRecord(message.params) ? message.params.name : undefined
  return TOOLS.some((tool) => tool.name === name) ? `tools/call ${String(name)}` : 'tools/call ?'
}

export function createMcpHandler(deps: McpDeps) {
  const metadataUrl = `${deps.resourceUrl}${METADATA_PATH}`

  function unauthorized(tokenSent: boolean): Response {
    const challenge = tokenSent
      ? `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`
      : `Bearer resource_metadata="${metadataUrl}"`
    return json(401, { error: { code: 'unauthorized' } }, { 'WWW-Authenticate': challenge })
  }

  function metadata(): Response {
    return json(200, {
      resource: deps.resourceUrl,
      authorization_servers: [deps.authorizationServer],
      bearer_methods_supported: ['header'],
      resource_name: 'Fin4n',
    })
  }

  async function connected(req: Request): Promise<Response> {
    const cors = corsHeaders(req.headers.get('Origin'), deps.allowedOrigins)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (req.method !== 'POST') return errorResponse('method_not_allowed', cors)
    try {
      const token = bearerToken(req)
      const claims = token === null ? null : await deps.verifyToken(token)
      // Só a sessão do PWA: o próprio Claude não dispara o aviso.
      if (token === null || claims === null || claims.client_id !== undefined) {
        return errorResponse('unauthorized', cors)
      }
      if (claims.aal !== 'aal2') return errorResponse('mfa_required', cors)

      const body = connectedBodySchema.safeParse(await readJson(req, 512))
      if (!body.success) return errorResponse('invalid_input', cors)

      const chatId = await deps.takeConnectNotice(token, body.data.client_id)
      if (chatId === null || deps.notifier === null) return jsonResponse(200, { sent: false }, cors)
      const sent = await deps.notifier.send(chatId, connectNoticeText(deps.now()))
      if (!sent) deps.log('mcp: aviso de conexão não saiu')
      return jsonResponse(200, { sent }, cors)
    } catch {
      deps.log('mcp: falha no aviso de conexão')
      return errorResponse('internal', cors)
    }
  }

  async function mcp(req: Request): Promise<Response> {
    const started = Date.now()
    const origin = req.headers.get('Origin')
    if (origin !== null && !MCP_ORIGINS.includes(origin)) {
      return json(403, { error: { code: 'forbidden_origin' } })
    }
    // Sem SSE (GET) nem sessão para encerrar (DELETE): só POST.
    if (req.method !== 'POST') {
      return json(405, { error: { code: 'method_not_allowed' } }, { Allow: 'POST' })
    }
    if (deps.clientIds.length === 0) {
      deps.log('mcp: MCP_OAUTH_CLIENT_ID ausente')
      return json(503, { error: { code: 'not_configured' } })
    }

    const token = bearerToken(req)
    if (token === null) return unauthorized(false)
    let claims: Claims | null
    try {
      claims = await deps.verifyToken(token)
    } catch {
      claims = null
    }
    // Só o token emitido para um cliente liberado; o do PWA e o de outro app não.
    if (
      claims === null ||
      claims.client_id === undefined ||
      !deps.clientIds.includes(claims.client_id)
    ) {
      return unauthorized(true)
    }

    const declared = Number(req.headers.get('Content-Length') ?? '0')
    if (declared > MAX_BODY_BYTES) return json(413, { error: { code: 'too_large' } })
    const text = await req.text()
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
      return json(413, { error: { code: 'too_large' } })
    }
    let message: unknown
    try {
      message = JSON.parse(text)
    } catch {
      return json(400, parseErrorResponse())
    }
    // Lote de mensagens saiu da spec em 2025-06-18: uma por pedido.
    if (Array.isArray(message)) {
      return json(400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Uma mensagem por pedido' },
      })
    }

    const who = (await sha256Hex(claims.sub)).slice(0, 8)
    const what = describe(message)
    let gate: CallGate
    try {
      gate = await deps.callGate(token)
    } catch {
      deps.log(`mcp: ${what} porta do banco falhou p=${who}`)
      return json(503, { error: { code: 'unavailable' } }, { 'Retry-After': '5' })
    }
    if (gate === 'no_grant') {
      deps.log(`mcp: ${what} sem concessão p=${who}`)
      return unauthorized(true)
    }
    if (gate === 'rate_limited') {
      deps.log(`mcp: ${what} limite p=${who}`)
      return json(429, { error: { code: 'rate_limited' } }, { 'Retry-After': '60' })
    }

    const response = await handleMessage(message, {
      tools: TOOLS,
      context: { getStore: () => Promise.resolve(deps.storeFor(token)), now: deps.now },
      log: deps.log,
      transport: 'http',
    })
    deps.log(`mcp: ${what} ${String(Date.now() - started)}ms p=${who}`)
    // Notificação (sem id) não tem resposta.
    if (response === null) return new Response(null, { status: 202, headers: baseHeaders() })
    return json(200, response)
  }

  return async (req: Request): Promise<Response> => {
    const path = subPath(req.url)
    if (path === '') {
      try {
        return await mcp(req)
      } catch {
        deps.log('mcp: falha interna')
        return json(500, { error: { code: 'internal' } })
      }
    }
    if (path === METADATA_PATH) {
      if (req.method !== 'GET') {
        return json(405, { error: { code: 'method_not_allowed' } }, { Allow: 'GET' })
      }
      return metadata()
    }
    if (path === '/conectado') return connected(req)
    return json(404, { error: { code: 'not_found' } })
  }
}
