/**
 * MCP remoto (ADR 0030) contra o Supabase local, do jeito que o Claude faz:
 * authorize → consentimento no PWA (concessão + approve) → troca do código com
 * PKCE e segredo → a função mcp por HTTP com o token do Claude → corte na hora.
 *
 * O cliente OAuth do Claude é registrado aqui com o id fixo de
 * supabase/config.jsonc (MCP_OAUTH_CLIENT_ID local). Nada vai para fora da máquina.
 */
import { createClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'

import { createReadyUser, env, sql, type ReadyUser } from './support.ts'

const CLIENT_ID = '00000000-0000-4000-8000-00000000c1a0'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const MCP_URL = `${env.url}/functions/v1/mcp`

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** Registra (uma vez) o cliente confidencial do Claude e devolve um segredo novo. */
async function claudeClientSecret(): Promise<string> {
  const admin = createClient(env.url, env.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const existing = await sql(`select 1 from auth.oauth_clients where id = '${CLIENT_ID}'`)
  if (existing.length === 0) {
    const created = await admin.auth.admin.oauth.createClient({
      client_name: 'Claude (local)',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'client_secret_post',
    })
    if (created.error) throw new Error(`cliente OAuth: ${created.error.message}`)
    await sql(
      `update auth.oauth_clients set id = '${CLIENT_ID}' where id = '${created.data.client_id}'`,
    )
  }
  const { data, error } = await admin.auth.admin.oauth.regenerateClientSecret(CLIENT_ID)
  if (error || data.client_secret === undefined) throw new Error('segredo do cliente OAuth')
  return data.client_secret
}

/**
 * O fluxo inteiro: o Claude pede a autorização, a pessoa aprova no PWA (com ou
 * sem a concessão do banco) e o Claude troca o código pelo token.
 */
async function connectClaude(user: ReadyUser, secret: string, grant = true): Promise<string> {
  return (await connectClaudeWithDetails(user, secret, grant)).token
}

async function connectClaudeWithDetails(
  user: ReadyUser,
  secret: string,
  grant = true,
): Promise<{
  token: string
  askedConsent: boolean
  /** O que a tela de consentimento descobre pelo pedido (mcp_authorization_client). */
  pending: unknown
}> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  )
  const authorize = new URL(`${env.url}/auth/v1/oauth/authorize`)
  authorize.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'teste',
  }).toString()
  const res = await fetch(authorize, { redirect: 'manual' })
  const location = res.headers.get('Location') ?? ''
  const authorizationId = new URL(location, env.url).searchParams.get('authorization_id')
  if (authorizationId === null) throw new Error(`authorize sem authorization_id (${res.status})`)

  const details = await user.client.auth.oauth.getAuthorizationDetails(authorizationId)
  if (details.error) throw new Error(`detalhes: ${details.error.message}`)
  const pending = await user.client.rpc('mcp_authorization_client', {
    p_authorization_id: authorizationId,
  })
  if (pending.error) throw new Error(`mcp_authorization_client: ${pending.error.code}`)
  if (grant) {
    const granted = await user.client.rpc('mcp_grant', { p_client_id: CLIENT_ID })
    if (granted.error) throw new Error(`mcp_grant: ${granted.error.code}`)
  }
  let redirectUrl: string
  if ('redirect_url' in details.data) {
    // O Auth lembra o consentimento: da segunda vez em diante, aprova sozinho.
    redirectUrl = details.data.redirect_url
  } else {
    const approved = await user.client.auth.oauth.approveAuthorization(authorizationId, {
      skipBrowserRedirect: true,
    })
    if (approved.error) throw new Error(`approve: ${approved.error.message}`)
    redirectUrl = approved.data.redirect_url
  }
  const code = new URL(redirectUrl).searchParams.get('code')
  if (code === null) throw new Error('approve sem code')

  const token = await fetch(`${env.url}/auth/v1/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: CLIENT_ID,
      client_secret: secret,
      code_verifier: verifier,
    }),
  })
  const body = (await token.json()) as { access_token?: string }
  if (body.access_token === undefined) throw new Error(`token: ${token.status}`)
  return {
    token: body.access_token,
    askedConsent: !('redirect_url' in details.data),
    pending: pending.data,
  }
}

let nextId = 1
async function mcp(token: string, method: string, params: unknown = {}) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  })
  const json =
    res.status === 200 ? ((await res.json()) as { result?: Record<string, unknown> }) : null
  if (json === null) await res.body?.cancel()
  return { res, result: json?.result }
}

async function tool(token: string, name: string, args: unknown = {}) {
  const { res, result } = await mcp(token, 'tools/call', { name, arguments: args })
  expect(res.status).toBe(200)
  const content = result as { isError: boolean; content: { text: string }[] }
  return { isError: content.isError, text: content.content[0]?.text ?? '' }
}

function claimsOf(jwt: string): Record<string, unknown> {
  const payload = jwt.split('.')[1] ?? ''
  return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>
}

const idOf = (text: string) => /id ([0-9a-f-]{36})/.exec(text)?.[1] ?? ''
const codeOf = (text: string) => /confirmacao: "([^"]+)"/.exec(text)?.[1] ?? ''

describe('MCP remoto contra o Supabase local', () => {
  let ana: ReadyUser
  let secret: string

  beforeAll(async () => {
    secret = await claudeClientSecret()
    ana = await createReadyUser('mcp-remoto-ana')
    const { error } = await ana.client.from('accounts').insert({ name: 'Bolso', kind: 'cash' })
    if (error) throw new Error(`conta: ${error.code}`)
  })

  it('sem a concessão do banco, o token do Claude não abre a função', async () => {
    const token = await connectClaude(ana, secret, false)
    const { res } = await mcp(token, 'initialize', { protocolVersion: '2025-06-18' })
    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toContain('resource_metadata=')
  })

  it('pedido inexistente: 404 oauth_authorization_not_found (a tela mostra "venceu")', async () => {
    const missing = await ana.client.auth.oauth.getAuthorizationDetails('nao-existe-123')
    expect(missing.error).toMatchObject({ status: 404, code: 'oauth_authorization_not_found' })
  })

  it('a sessão do PWA não entra pela função mcp', async () => {
    const { data } = await ana.client.auth.getSession()
    const { res } = await mcp(data.session?.access_token ?? '', 'tools/list')
    expect(res.status).toBe(401)
  })

  it('aprovado: lê, lança, edita e exclui com código, como a própria pessoa', async () => {
    const token = await connectClaude(ana, secret)
    expect(claimsOf(token)).toMatchObject({ aal: 'aal1', client_id: CLIENT_ID })

    const init = await mcp(token, 'initialize', { protocolVersion: '2025-06-18' })
    expect(init.res.status).toBe(200)
    expect(init.result).toMatchObject({ protocolVersion: '2025-06-18' })

    const list = await mcp(token, 'tools/list')
    expect((list.result?.tools as unknown[]).length).toBe(7)

    expect((await tool(token, 'contas_e_categorias')).text).toContain('Bolso')
    const created = await tool(token, 'lancar', { frase: 'almoço 32,50 bolso' })
    expect(created.isError).toBe(false)
    expect(created.text).toContain('Almoço · -R$ 32,50 · Bolso')
    const id = idOf(created.text)

    // Retentativa com a resposta perdida: não lança de novo.
    const again = await tool(token, 'lancar', { frase: 'almoço 32,50 bolso' })
    expect(again.isError).toBe(true)
    expect(again.text).toContain('Já está lançado')

    // O app (sessão do PWA) vê o que o Claude lançou.
    const seen = await ana.client.from('transactions').select('id').eq('id', id)
    expect(seen.data).toHaveLength(1)

    const preview = await tool(token, 'excluir_lancamento', { id })
    expect(preview.text).toContain('Nada foi excluído ainda')
    const deleted = await tool(token, 'excluir_lancamento', {
      id,
      confirmacao: codeOf(preview.text),
    })
    expect(deleted.text).toContain('Excluído')
  })

  it('o aviso de conexão só sai uma vez por aprovação', async () => {
    await connectClaude(ana, secret)
    const { data } = await ana.client.auth.getSession()
    const notify = () =>
      fetch(`${MCP_URL}/conectado`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${data.session?.access_token ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ client_id: CLIENT_ID }),
      })
    // Sem Telegram vinculado, nada a mandar; a rota responde do mesmo jeito.
    const first = await notify()
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ sent: false })
    const rows = await sql<{ notified: boolean }>(
      `select notified_at is not null as notified from private.mcp_grants g
       join auth.users u on u.id = g.user_id where u.email = '${ana.email}'`,
    )
    expect(rows).toEqual([{ notified: true }])
  })

  it('o token do Claude não troca senha, e-mail nem 2FA pelo Auth', async () => {
    const token = await connectClaude(ana, secret)
    const auth = (method: string, path: string, body?: unknown) =>
      fetch(`${env.url}/auth/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: env.publishableKey,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }).then(async (res) => {
        await res.body?.cancel()
        return res.status
      })

    const factors = await ana.client.auth.mfa.listFactors()
    const factorId = factors.data?.totp[0]?.id ?? ''
    expect(factorId).not.toBe('')

    expect(await auth('PUT', '/user', { password: 'Outra-Senha-2026-xyz' })).toBeGreaterThanOrEqual(
      400,
    )
    expect(await auth('PUT', '/user', { email: 'outro-mcp@exemplo.test' })).toBeGreaterThanOrEqual(
      400,
    )
    expect(await auth('POST', '/factors', { factor_type: 'totp' })).toBeGreaterThanOrEqual(400)
    expect(await auth('DELETE', `/factors/${factorId}`)).toBeGreaterThanOrEqual(400)

    // Nada mudou: a pessoa entra com a mesma senha e o mesmo fator.
    const after = await ana.client.auth.mfa.listFactors()
    expect(after.data?.totp.map((f) => f.id)).toEqual([factorId])
    const rows = await sql<{ email: string }>(
      `select email from auth.users where email = '${ana.email}'`,
    )
    expect(rows).toHaveLength(1)
  })

  it('cortar em Ajustes para o Claude no pedido seguinte', async () => {
    const token = await connectClaude(ana, secret)
    expect((await tool(token, 'contas_e_categorias')).isError).toBe(false)

    const revoked = await ana.client.rpc('mcp_revoke', { p_client_id: CLIENT_ID })
    expect(revoked.data).toBe(true)

    const { res } = await mcp(token, 'tools/call', { name: 'contas_e_categorias', arguments: {} })
    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toContain('error="invalid_token"')

    // Só o corte do banco não basta para a tela de aprovação voltar: o Auth
    // ainda lembra o consentimento e emite token novo sozinho (que o portão
    // barra). Por isso Ajustes também revoga o consentimento no Auth.
    const silent = await connectClaudeWithDetails(ana, secret, false)
    expect(silent.askedConsent).toBe(false)
    // A tela descobre pelo pedido qual app é e que falta a concessão: é o que
    // a faz pedir a aprovação de novo em vez de devolver o código direto.
    expect(silent.pending).toEqual([{ client_id: CLIENT_ID, has_grant: false }])
    expect((await mcp(silent.token, 'tools/list')).res.status).toBe(401)

    // Aprovada de novo nessa tela (concessão antes de devolver o código), o
    // token que o Auth emitiu sozinho passa a valer.
    await ana.client.rpc('mcp_revoke', { p_client_id: CLIENT_ID })
    const reconfirmed = await connectClaudeWithDetails(ana, secret, true)
    expect(reconfirmed.askedConsent).toBe(false)
    expect((await tool(reconfirmed.token, 'contas_e_categorias')).isError).toBe(false)
    await ana.client.rpc('mcp_revoke', { p_client_id: CLIENT_ID })

    const forgot = await ana.client.auth.oauth.revokeGrant({ clientId: CLIENT_ID })
    expect(forgot.error).toBeNull()
    const fresh = await connectClaudeWithDetails(ana, secret)
    expect(fresh.askedConsent).toBe(true)
    expect((await tool(fresh.token, 'contas_e_categorias')).isError).toBe(false)
  })
})
