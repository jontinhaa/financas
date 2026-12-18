import { createFakeStore } from '../../../apps/mcp/src/testing.ts'
import { assertEquals, claims, errorCode, ORIGIN, USER_ID } from '../_shared/testing.ts'
import {
  connectNoticeText,
  createMcpHandler,
  MAX_BODY_BYTES,
  parseClientIds,
  type CallGate,
} from './handler.ts'

const CLIENT_ID = '7c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const MUSE_CLIENT = '0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d'
const OTHER_CLIENT = '11111111-2222-4333-8444-555555555555'
const BASE = 'https://projeto.supabase.test'
const RESOURCE = `${BASE}/functions/v1/mcp`
const METADATA = `${RESOURCE}/.well-known/oauth-protected-resource`

const TOKENS = {
  'token-claude': claims({ aal: 'aal1', client_id: CLIENT_ID }),
  'token-muse': claims({ aal: 'aal1', client_id: MUSE_CLIENT }),
  'token-outro-app': claims({ aal: 'aal1', client_id: OTHER_CLIENT }),
  'token-pwa': claims({ aal: 'aal2' }),
  'token-pwa-aal1': claims({ aal: 'aal1' }),
} as const

function setup(
  opts: {
    gate?: CallGate | 'falha'
    clientIds?: string[]
    notice?: number | null
    sendOk?: boolean
    notifier?: boolean
  } = {},
) {
  const logs: string[] = []
  const gates: string[] = []
  const stores: string[] = []
  const notices: { token: string; clientId: string }[] = []
  const sent: { chatId: number; text: string }[] = []
  const handler = createMcpHandler({
    resourceUrl: RESOURCE,
    authorizationServer: `${BASE}/auth/v1`,
    clientIds: opts.clientIds ?? [CLIENT_ID],
    allowedOrigins: [ORIGIN],
    verifyToken: (token) =>
      Promise.resolve(token in TOKENS ? TOKENS[token as keyof typeof TOKENS] : null),
    callGate: (token) => {
      gates.push(token)
      if (opts.gate === 'falha') return Promise.reject(new Error('banco fora'))
      return Promise.resolve(opts.gate ?? 'ok')
    },
    storeFor: (token) => {
      stores.push(token)
      return createFakeStore(undefined, () => new Date('2026-12-14T15:00:00Z'))
    },
    takeConnectNotice: (token, clientId) => {
      notices.push({ token, clientId })
      return Promise.resolve(opts.notice === undefined ? 4242 : opts.notice)
    },
    notifier:
      opts.notifier === false
        ? null
        : {
            send: (chatId, text) => {
              sent.push({ chatId, text })
              return Promise.resolve(opts.sendOk ?? true)
            },
          },
    now: () => new Date('2026-12-14T15:00:00Z'),
    log: (m) => logs.push(m),
  })
  return { handler, logs, gates, stores, notices, sent }
}

function rpc(
  body: unknown,
  opts: { token?: string | null; origin?: string; path?: string; method?: string } = {},
): Request {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  })
  const token = opts.token === undefined ? 'token-claude' : opts.token
  if (token !== null) headers.set('Authorization', `Bearer ${token}`)
  if (opts.origin !== undefined) headers.set('Origin', opts.origin)
  const method = opts.method ?? 'POST'
  return new Request(`http://localhost/mcp${opts.path ?? ''}`, {
    method,
    headers,
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })
}

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude' } },
}

// ---------------------------------------------------------------------------
// Descoberta e autenticação
// ---------------------------------------------------------------------------

Deno.test('mcp: sem token, 401 com o endereço de descoberta do OAuth', async () => {
  const { handler, gates } = setup()
  const res = await handler(rpc(INITIALIZE, { token: null }))
  assertEquals(res.status, 401)
  assertEquals(res.headers.get('WWW-Authenticate'), `Bearer resource_metadata="${METADATA}"`)
  assertEquals(gates.length, 0)
})

Deno.test('mcp: os metadados do recurso apontam para o Auth do projeto', async () => {
  const { handler } = setup()
  const res = await handler(
    rpc(null, { token: null, method: 'GET', path: '/.well-known/oauth-protected-resource' }),
  )
  assertEquals(res.status, 200)
  const body = (await res.json()) as Record<string, unknown>
  assertEquals(body.resource, RESOURCE)
  assertEquals(body.authorization_servers, [`${BASE}/auth/v1`])
})

Deno.test('mcp: token inválido, do PWA ou de outro app é recusado antes do banco', async () => {
  const { handler, gates, stores } = setup()
  for (const token of ['token-falso', 'token-pwa', 'token-outro-app']) {
    const res = await handler(rpc(INITIALIZE, { token }))
    assertEquals(res.status, 401, token)
    assertEquals(
      res.headers.get('WWW-Authenticate'),
      `Bearer error="invalid_token", resource_metadata="${METADATA}"`,
      token,
    )
  }
  assertEquals(gates.length, 0)
  assertEquals(stores.length, 0)
})

Deno.test('mcp: sem MCP_OAUTH_CLIENT_ID configurado, a função não abre', async () => {
  const { handler, logs } = setup({ clientIds: [] })
  const res = await handler(rpc(INITIALIZE))
  assertEquals(res.status, 503)
  assertEquals(logs, ['mcp: MCP_OAUTH_CLIENT_ID ausente'])
})

Deno.test(
  'mcp: sem concessão (acesso cortado), 401 para o Claude refazer a autorização',
  async () => {
    const { handler, stores } = setup({ gate: 'no_grant' })
    const res = await handler(rpc(INITIALIZE))
    assertEquals(res.status, 401)
    assertEquals(
      res.headers.get('WWW-Authenticate'),
      `Bearer error="invalid_token", resource_metadata="${METADATA}"`,
    )
    assertEquals(stores.length, 0)
  },
)

Deno.test('mcp: passou do limite do minuto, 429 com Retry-After', async () => {
  const { handler } = setup({ gate: 'rate_limited' })
  const res = await handler(rpc(INITIALIZE))
  assertEquals(res.status, 429)
  assertEquals(res.headers.get('Retry-After'), '60')
})

Deno.test('mcp: banco fora na porta de entrada, 503', async () => {
  const { handler } = setup({ gate: 'falha' })
  const res = await handler(rpc(INITIALIZE))
  assertEquals(res.status, 503)
})

// ---------------------------------------------------------------------------
// Transporte
// ---------------------------------------------------------------------------

Deno.test('mcp: initialize responde JSON sem cache e sem CORS', async () => {
  const { handler } = setup()
  const res = await handler(rpc(INITIALIZE))
  assertEquals(res.status, 200)
  assertEquals(res.headers.get('Content-Type'), 'application/json; charset=utf-8')
  assertEquals(res.headers.get('Cache-Control'), 'no-store')
  assertEquals(res.headers.get('X-Content-Type-Options'), 'nosniff')
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), null)
  const body = (await res.json()) as { id: number; result: { protocolVersion: string } }
  assertEquals(body.id, 1)
  assertEquals(body.result.protocolVersion, '2025-06-18')
})

Deno.test('mcp: notificação volta 202 sem corpo', async () => {
  const { handler } = setup()
  const res = await handler(rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }))
  assertEquals(res.status, 202)
  assertEquals(await res.text(), '')
})

Deno.test('mcp: chama a ferramenta com o token do próprio Claude', async () => {
  const { handler, stores } = setup()
  const res = await handler(
    rpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'contas_e_categorias', arguments: {} },
    }),
  )
  assertEquals(res.status, 200)
  const body = (await res.json()) as { result: { isError: boolean; content: { text: string }[] } }
  assertEquals(body.result.isError, false)
  assertEquals(body.result.content[0]?.text.includes('Inter'), true)
  assertEquals(stores, ['token-claude'])
})

Deno.test('mcp: GET e DELETE não existem (sem SSE nem sessão)', async () => {
  const { handler } = setup()
  for (const method of ['GET', 'DELETE']) {
    const res = await handler(rpc(null, { method }))
    assertEquals(res.status, 405, method)
    assertEquals(res.headers.get('Allow'), 'POST', method)
  }
})

Deno.test('mcp: Origin de fora do Claude e do Muse é recusado; os deles passam', async () => {
  const { handler } = setup()
  for (const origin of [
    'https://site.exemplo.test',
    'https://meta.ai',
    'https://agent.meta.ai.golpe.test',
    'http://agent.meta.ai',
  ]) {
    assertEquals((await handler(rpc(INITIALIZE, { origin }))).status, 403, origin)
  }
  assertEquals((await handler(rpc(INITIALIZE, { origin: 'https://claude.ai' }))).status, 200)
  assertEquals((await handler(rpc(INITIALIZE, { origin: 'https://agent.meta.ai' }))).status, 200)
})

Deno.test('mcp: com o Muse na lista, o token dele entra e o de outro app não', async () => {
  const { handler } = setup({ clientIds: [CLIENT_ID, MUSE_CLIENT] })
  assertEquals((await handler(rpc(INITIALIZE, { token: 'token-muse' }))).status, 200)
  assertEquals((await handler(rpc(INITIALIZE, { token: 'token-claude' }))).status, 200)
  assertEquals((await handler(rpc(INITIALIZE, { token: 'token-outro-app' }))).status, 401)
  assertEquals((await handler(rpc(INITIALIZE, { token: 'token-pwa' }))).status, 401)
})

Deno.test('mcp: sem o Muse na lista, o token dele é recusado', async () => {
  const { handler } = setup()
  assertEquals((await handler(rpc(INITIALIZE, { token: 'token-muse' }))).status, 401)
})

Deno.test('mcp: parseClientIds aceita um ou vários IDs e descarta o resto', () => {
  assertEquals(parseClientIds(undefined), [])
  assertEquals(parseClientIds(''), [])
  assertEquals(parseClientIds(CLIENT_ID), [CLIENT_ID])
  assertEquals(parseClientIds(` ${CLIENT_ID} , ${MUSE_CLIENT.toUpperCase()},,`), [
    CLIENT_ID,
    MUSE_CLIENT,
  ])
  assertEquals(parseClientIds('*'), [])
  assertEquals(parseClientIds('nao-e-uuid,%'), [])
})

Deno.test('mcp: JSON quebrado, lote e corpo grande demais', async () => {
  const { handler } = setup()
  const broken = await handler(rpc('{"jsonrpc":'))
  assertEquals(broken.status, 400)
  assertEquals(((await broken.json()) as { error: { code: number } }).error.code, -32700)

  const batch = await handler(rpc([INITIALIZE, INITIALIZE]))
  assertEquals(batch.status, 400)
  assertEquals(((await batch.json()) as { error: { code: number } }).error.code, -32600)

  const big = await handler(rpc({ ...INITIALIZE, extra: 'x'.repeat(MAX_BODY_BYTES) }))
  assertEquals(big.status, 413)
})

Deno.test('mcp: o log leva só método, ferramenta, tempo e hash curto da pessoa', async () => {
  const { handler, logs } = setup()
  await handler(
    rpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'lancar', arguments: { frase: 'almoço 32 inter' } },
    }),
  )
  await handler(
    rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ana@exemplo.test' } }),
  )
  const all = logs.join('\n')
  for (const secret of ['token-claude', USER_ID, 'almoço', 'ana@exemplo.test']) {
    assertEquals(all.includes(secret), false, `o log levou ${secret}`)
  }
  assertEquals(/^mcp: tools\/call lancar \d+ms p=[0-9a-f]{8}$/.test(logs[0] ?? ''), true, logs[0])
  assertEquals(/^mcp: tools\/call \? \d+ms p=[0-9a-f]{8}$/.test(logs[1] ?? ''), true, logs[1])
})

Deno.test('mcp: caminho desconhecido é 404', async () => {
  const { handler } = setup()
  assertEquals((await handler(rpc(INITIALIZE, { path: '/outra' }))).status, 404)
})

// ---------------------------------------------------------------------------
// Aviso de conexão (/conectado), chamado pelo PWA logo depois de aprovar
// ---------------------------------------------------------------------------

function connected(token: string | null, body: unknown = { client_id: CLIENT_ID }): Request {
  return rpc(body, { token, origin: ORIGIN, path: '/conectado' })
}

Deno.test('mcp/conectado: avisa no Telegram uma vez, com CORS do PWA', async () => {
  const { handler, sent, notices } = setup()
  const res = await handler(connected('token-pwa'))
  assertEquals(res.status, 200)
  assertEquals(await res.json(), { sent: true })
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), ORIGIN)
  assertEquals(notices, [{ token: 'token-pwa', clientId: CLIENT_ID }])
  assertEquals(sent, [{ chatId: 4242, text: connectNoticeText(new Date('2026-12-14T15:00:00Z')) }])
  assertEquals(sent[0]?.text.includes('12:00'), true, 'hora de Belém')
})

Deno.test('mcp/conectado: já avisado ou sem Telegram, não manda nada', async () => {
  const already = setup({ notice: null })
  assertEquals(await (await already.handler(connected('token-pwa'))).json(), { sent: false })
  assertEquals(already.sent.length, 0)

  const noBot = setup({ notifier: false })
  assertEquals(await (await noBot.handler(connected('token-pwa'))).json(), { sent: false })
})

Deno.test('mcp/conectado: só a sessão do PWA com 2FA, e corpo no formato', async () => {
  const { handler, notices } = setup()
  assertEquals(await errorCode(await handler(connected(null))), 'unauthorized')
  assertEquals(await errorCode(await handler(connected('token-claude'))), 'unauthorized')
  assertEquals(await errorCode(await handler(connected('token-pwa-aal1'))), 'mfa_required')
  assertEquals(
    await errorCode(await handler(connected('token-pwa', { client_id: 'x' }))),
    'invalid_input',
  )
  assertEquals(notices.length, 0)
})

Deno.test('mcp/conectado: preflight do navegador', async () => {
  const { handler } = setup()
  const res = await handler(rpc(null, { method: 'OPTIONS', origin: ORIGIN, path: '/conectado' }))
  assertEquals(res.status, 204)
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), ORIGIN)
})
