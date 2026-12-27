/**
 * Porta do conector do Claude (fatia 19, ADR 0030): o servidor OAuth do
 * Supabase (pedido, aprovar, negar, esquecer o consentimento) e a nossa
 * concessão no banco (mcp_grant, mcp_revoke, mcp_grants_list), que é o que de
 * fato abre os dados. A tela depende só disto; os testes usam um falso.
 */

export type ConnectErrorCode =
  /** Pedido vencido, já usado ou de outra pessoa (o Auth responde 404). */
  | 'expired'
  /** Cliente OAuth que não é o confidencial cadastrado (P0002 no mcp_grant). */
  | 'unknown_client'
  /** Falta TOTP recente para conceder (28000 no mcp_grant). */
  | 'reauth_required'
  /** Sessão sem 2FA (42501). */
  | 'insufficient_aal'
  | 'rate_limited'
  | 'network'
  | 'unknown'

export type ConnectResult<T> = { ok: true; value: T } | { ok: false; error: ConnectErrorCode }

export const connectOk = <T>(value: T): ConnectResult<T> => ({ ok: true, value })
export const connectFail = <T>(error: ConnectErrorCode): ConnectResult<T> => ({
  ok: false,
  error,
})

export type AuthorizationRequest =
  /** O Auth pede o consentimento: a tela mostra o cartão. */
  | { kind: 'consent'; clientId: string; redirectUri: string }
  /**
   * O Auth lembrou o consentimento e já emitiu o código (`redirectUrl`).
   * `hasGrant` diz se a nossa concessão está ativa; sem ela, a tela pede a
   * aprovação de novo antes de devolver o código. `clientId` null = o banco
   * não achou o pedido (trata como vencido).
   */
  | { kind: 'ready'; redirectUrl: string; clientId: string | null; hasGrant: boolean }

export interface Connection {
  clientId: string
  /** Nome cadastrado no Auth (cliente registrado à mão); null se não veio. */
  name: string | null
  approvedAt: string
}

/** Ver e cortar o que já foi aprovado. */
export interface ConnectionsGateway {
  listConnections(): Promise<ConnectResult<Connection[]>>
  /** Corta a nossa concessão (vale na hora). true = havia uma ativa. */
  revoke(clientId: string): Promise<ConnectResult<boolean>>
  /** Esquece o consentimento no Auth e derruba as sessões do cliente. */
  forgetConsent(clientId: string): Promise<ConnectResult<void>>
  /** Endereço que a pessoa cola no claude.ai. */
  readonly connectorUrl: string
}

export interface ConnectGateway extends ConnectionsGateway {
  getAuthorization(id: string): Promise<ConnectResult<AuthorizationRequest>>
  /** O último 2FA da sessão foi há menos de ~4,5 minutos? */
  totpIsFresh(): Promise<boolean>
  /** Grava a nossa concessão (aal2 + TOTP recente). Idempotente. */
  grant(clientId: string): Promise<ConnectResult<void>>
  /** Aprova no Auth; devolve o endereço de volta com o código. */
  approve(id: string): Promise<ConnectResult<string>>
  /** Nega no Auth; devolve o endereço de volta com access_denied. */
  deny(id: string): Promise<ConnectResult<string>>
  /**
   * Pede o aviso de conexão no Telegram. Nunca falha (o aviso é extra); a
   * tela espera no máximo um instante antes de voltar para o Claude.
   */
  notifyConnected(clientId: string): Promise<void>
  /** Sai do app para o Claude (o endereço já foi conferido pela tela). */
  leaveTo(url: string): void
}
