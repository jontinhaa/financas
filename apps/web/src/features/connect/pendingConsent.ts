/**
 * O pedido de conexão do Claude que espera a pessoa entrar (fatia 19).
 *
 * O Auth manda para /oauth/consent?authorization_id=...; sem sessão, o
 * StepGate leva ao login e o endereço se perde. Por isso o id vai para o
 * sessionStorage (some ao fechar a aba) com a mesma validade do pedido no Auth
 * (10 minutos), e o StepGate traz a pessoa de volta à aprovação depois do 2FA.
 * O id não é dado pessoal, mas sai do endereço assim que é guardado.
 *
 * Funções puras com o Storage injetado; os embrulhos do navegador ficam no fim.
 */
import { isAuthorizationId } from '@financas/app-data/connect/domain/consent.ts'

export const CONSENT_PATH = '/oauth/consent'
export const CONSENT_TTL_MS = 10 * 60_000
export const CONSENT_STORAGE_KEY = 'financas.conector'

export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type PendingConsent =
  { state: 'none' } | { state: 'fresh'; id: string } | { state: 'expired' }

interface StoredConsent {
  id: string
  at: number
}

function parse(raw: string | null): StoredConsent | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const { id, at } = value as { id?: unknown; at?: unknown }
    if (typeof id !== 'string' || !isAuthorizationId(id) || typeof at !== 'number') return null
    return { id, at }
  } catch {
    return null
  }
}

const isFresh = (item: StoredConsent, now: number) =>
  now - item.at >= 0 && now - item.at <= CONSENT_TTL_MS

/**
 * Na abertura do app: se o endereço é a tela de consentimento com um id
 * válido, guarda (substitui o anterior) e devolve o endereço limpo para o
 * replaceState. null = nada a fazer.
 */
export function captureConsent(href: string, storage: KeyValueStore, now: number): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  if (url.pathname !== CONSENT_PATH || !url.searchParams.has('authorization_id')) return null
  const id = url.searchParams.get('authorization_id')
  url.searchParams.delete('authorization_id')
  if (isAuthorizationId(id)) {
    storage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ id, at: now } satisfies StoredConsent))
  }
  return `${url.pathname}${url.search}${url.hash}`
}

export function peekConsent(storage: KeyValueStore, now: number): PendingConsent {
  const raw = storage.getItem(CONSENT_STORAGE_KEY)
  if (raw === null) return { state: 'none' }
  const item = parse(raw)
  if (item === null || !isFresh(item, now)) return { state: 'expired' }
  return { state: 'fresh', id: item.id }
}

export function clearConsent(storage: KeyValueStore): void {
  storage.removeItem(CONSENT_STORAGE_KEY)
}

// ----------------------------------------------------------------------------
// Navegador. Sem sessionStorage (modo restrito), segue como se não houvesse nada.
// ----------------------------------------------------------------------------

export function readPendingConsent(): PendingConsent {
  try {
    return peekConsent(window.sessionStorage, Date.now())
  } catch {
    return { state: 'none' }
  }
}

export function forgetPendingConsent(): void {
  try {
    clearConsent(window.sessionStorage)
  } catch {
    // Sem sessionStorage, não há o que apagar.
  }
}

/** Antes do roteador, em main.tsx. Nunca falha: o app abre do mesmo jeito. */
export function capturePendingConsent(): void {
  try {
    const clean = captureConsent(window.location.href, window.sessionStorage, Date.now())
    if (clean !== null) window.history.replaceState(window.history.state, '', clean)
  } catch {
    // O Claude pode pedir de novo; a tela mostra "nenhum pedido".
  }
}
