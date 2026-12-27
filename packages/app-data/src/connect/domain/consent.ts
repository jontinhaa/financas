/**
 * Regras puras da tela de consentimento do conector (fatia 19, ADR 0030;
 * Muse no ADR 0031): quem pode receber o código, o formato do pedido e a resposta de
 * "negado" quando o Auth já aprovou sozinho.
 */

/** Um app que pode receber o código: o nome na tela e a empresa que guarda os dados. */
export interface TrustedApp {
  readonly name: string
  readonly company: string
}

const CLAUDE: TrustedApp = { name: 'Claude', company: 'Anthropic' }
const MUSE: TrustedApp = { name: 'Muse', company: 'Meta' }

/**
 * Para onde a tela aceita devolver a pessoa, com o app de cada domínio. Cada
 * cliente OAuth tem o redirect exato registrado no Supabase; esta lista é a
 * segunda barreira: domínio fora dela vira tela de bloqueio. Comparação exata
 * do domínio, só https e sem curinga (ADR 0030 e 0031).
 *
 * Map, e não objeto: um domínio como "constructor" não pode achar nada no
 * protótipo.
 */
const TRUSTED_APPS: ReadonlyMap<string, TrustedApp> = new Map([
  ['claude.ai', CLAUDE],
  ['claude.com', CLAUDE],
  // Muse, o agente da Meta (ADR 0031): retorno em agent.meta.ai.
  ['agent.meta.ai', MUSE],
])

export const TRUSTED_REDIRECT_HOSTS: readonly string[] = [...TRUSTED_APPS.keys()]

/** O domínio de um endereço https, ou null se não for https válido. */
export function redirectHost(url: string): string | null {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' ? parsed.hostname : null
  } catch {
    return null
  }
}

/** O app que recebe o código nesse endereço, ou null se não for confiável. */
export function trustedAppFor(url: string): TrustedApp | null {
  const host = redirectHost(url)
  return host === null ? null : (TRUSTED_APPS.get(host) ?? null)
}

export function isTrustedRedirect(url: string): boolean {
  return trustedAppFor(url) !== null
}

/**
 * O authorization_id do Supabase: letras minúsculas e números (32 hoje).
 * Aceita um pouco mais de folga, nunca nada que mude o caminho da API.
 */
const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{8,128}$/

export function isAuthorizationId(value: string | null): value is string {
  return value !== null && AUTHORIZATION_ID.test(value)
}

/**
 * Resposta "negado" do OAuth (RFC 6749, 4.1.2.1) montada a partir do
 * redirect_url que o Auth já entregou com o código: tira o code, põe
 * error=access_denied e mantém o state, que o app usa para casar a volta.
 * Serve quando o Auth aprovou sozinho (consentimento lembrado) e a pessoa nega
 * na nossa tela: o código não chega ao app. null se o endereço não é confiável.
 */
export function deniedRedirect(readyUrl: string): string | null {
  if (!isTrustedRedirect(readyUrl)) return null
  const url = new URL(readyUrl)
  const state = url.searchParams.get('state')
  url.search = ''
  url.hash = ''
  url.searchParams.set('error', 'access_denied')
  if (state !== null) url.searchParams.set('state', state)
  return url.toString()
}

/** Folga para o relógio: o banco exige TOTP de até 300 s no mcp_grant. */
export const TOTP_FRESH_SECONDS = 270

/**
 * O último TOTP da sessão foi há pouco? Lê o `amr` do JWT da sessão
 * (lista de { method, timestamp }). Sem TOTP, ou ilegível: não.
 */
export function totpIsFresh(amr: unknown, nowSeconds: number): boolean {
  if (!Array.isArray(amr)) return false
  let latest: number | null = null
  for (const entry of amr as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown }
    if (method !== 'totp' || typeof timestamp !== 'number') continue
    latest = latest === null ? timestamp : Math.max(latest, timestamp)
  }
  return latest !== null && nowSeconds - latest <= TOTP_FRESH_SECONDS
}
