/**
 * Adaptador falso da porta ConnectGateway, em memória, para os testes de tela.
 * Imita o que importa do Auth e do banco: o pedido que vence ou que o Auth
 * aprova sozinho, a concessão que exige TOTP recente e o corte.
 */
import {
  connectFail,
  connectOk,
  type AuthorizationRequest,
  type ConnectErrorCode,
  type ConnectGateway,
  type ConnectResult,
  type Connection,
} from '../features/connect/data/connectGateway.ts'

export const CLAUDE_CLIENT = '00000000-0000-4000-8000-00000000c1a0'
export const CLAUDE_REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
export const MUSE_CLIENT = '00000000-0000-4000-8000-0000000003e5'
export const MUSE_REDIRECT = 'https://agent.meta.ai/api/hatch/oauth/callback'
export const AUTH_ID = '3ydteivc756nsggdb5hcrws5ntinrmhb'

export class FakeConnectGateway implements ConnectGateway {
  readonly connectorUrl = 'https://projeto.test/functions/v1/mcp'
  /** O que o Auth responde ao pedido. */
  request: ConnectResult<AuthorizationRequest> = connectOk({
    kind: 'consent',
    clientId: CLAUDE_CLIENT,
    redirectUri: CLAUDE_REDIRECT,
  })
  /** Para onde o Auth devolve no approve e no deny, e de qual cliente. */
  redirect = CLAUDE_REDIRECT
  client = CLAUDE_CLIENT
  fresh = true
  /** Concessões ativas (clientId → aprovado em). */
  grants = new Map<string, string>()
  /** Consentimentos lembrados no Auth. */
  consents = new Set<string>()
  calls: string[] = []
  left: string[] = []
  notified: string[] = []
  /** Próxima falha por método. */
  failNext: Partial<
    Record<
      'grant' | 'approve' | 'deny' | 'revoke' | 'forget' | 'list',
      ConnectErrorCode | undefined
    >
  > = {}
  names = new Map<string, string>([
    [CLAUDE_CLIENT, 'Claude'],
    [MUSE_CLIENT, 'Muse'],
  ])
  /** Segura a resposta do grant até o teste soltar (para o toque duplo). */
  holdGrant: Promise<void> | null = null

  private takeFailure(method: keyof FakeConnectGateway['failNext']): ConnectErrorCode | null {
    const code = this.failNext[method]
    if (code === undefined) return null
    this.failNext[method] = undefined
    return code
  }

  getAuthorization = (id: string): Promise<ConnectResult<AuthorizationRequest>> => {
    this.calls.push(`get:${id}`)
    return Promise.resolve(this.request)
  }

  totpIsFresh = (): Promise<boolean> => Promise.resolve(this.fresh)

  grant = async (clientId: string): Promise<ConnectResult<void>> => {
    this.calls.push(`grant:${clientId}`)
    if (this.holdGrant !== null) await this.holdGrant
    const failure = this.takeFailure('grant')
    if (failure !== null) return connectFail(failure)
    if (!this.fresh) return connectFail('reauth_required')
    this.grants.set(clientId, '2026-12-15T12:00:00Z')
    return connectOk(undefined)
  }

  approve = (id: string): Promise<ConnectResult<string>> => {
    this.calls.push(`approve:${id}`)
    const failure = this.takeFailure('approve')
    if (failure !== null) return Promise.resolve(connectFail(failure))
    this.consents.add(this.client)
    return Promise.resolve(connectOk(`${this.redirect}?code=codigo-novo&state=s1`))
  }

  deny = (id: string): Promise<ConnectResult<string>> => {
    this.calls.push(`deny:${id}`)
    const failure = this.takeFailure('deny')
    if (failure !== null) return Promise.resolve(connectFail(failure))
    return Promise.resolve(connectOk(`${this.redirect}?error=access_denied&state=s1`))
  }

  revoke = (clientId: string): Promise<ConnectResult<boolean>> => {
    this.calls.push(`revoke:${clientId}`)
    const failure = this.takeFailure('revoke')
    if (failure !== null) return Promise.resolve(connectFail(failure))
    return Promise.resolve(connectOk(this.grants.delete(clientId)))
  }

  forgetConsent = (clientId: string): Promise<ConnectResult<void>> => {
    this.calls.push(`forget:${clientId}`)
    const failure = this.takeFailure('forget')
    if (failure !== null) return Promise.resolve(connectFail(failure))
    this.consents.delete(clientId)
    return Promise.resolve(connectOk(undefined))
  }

  listConnections = (): Promise<ConnectResult<Connection[]>> => {
    const failure = this.takeFailure('list')
    if (failure !== null) return Promise.resolve(connectFail(failure))
    return Promise.resolve(
      connectOk(
        [...this.grants].map(([clientId, approvedAt]) => ({
          clientId,
          name: this.names.get(clientId) ?? null,
          approvedAt,
        })),
      ),
    )
  }

  notifyConnected = (clientId: string): Promise<void> => {
    this.notified.push(clientId)
    return Promise.resolve()
  }

  leaveTo = (url: string): void => {
    this.left.push(url)
  }
}
