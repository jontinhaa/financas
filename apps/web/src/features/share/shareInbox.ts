/**
 * Caminho do texto compartilhado pelo Android até a caixa "Lance ou pergunte"
 * (fatia 13b). O texto nunca passa pela URL (AGENTS.md: nada de dado pessoal
 * em URL): o share target é POST, o service worker guarda o texto numa
 * entrada única do Cache e a página lê e apaga na hora. Do Cache ele vai ao
 * sessionStorage (some ao fechar a aba) com validade de 10 minutos.
 *
 * Funções puras, com as APIs do navegador injetadas: o mesmo código roda no
 * service worker e nos testes.
 */
import { SHARED_TEXT_MAX_LENGTH } from '@financas/core'

export const SHARE_ACTION = '/compartilhar'
export const SHARE_CACHE = 'share-inbox'
/** Chave da entrada única no Cache (não é rota: nada a serve). */
export const SHARE_CACHE_KEY = '/__share-inbox'
/** Para onde o service worker manda depois de guardar. */
export const SHARE_LANDING = '/?compartilhado=1'
export const SHARE_TTL_MS = 10 * 60_000
/** Onde o texto espera no sessionStorage (exportado para os testes). */
export const SHARE_STORAGE_KEY = 'financas.compartilhado'

/** O pedaço do sessionStorage que isto usa (o service worker não tem Storage). */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface SharedItem {
  text: string
  /** Quando chegou (ms). */
  at: number
}

/**
 * O que veio no formulário do compartilhar. Junta título e texto (alguns apps
 * mandam o conteúdo no título) e corta no teto. O campo `url` é ignorado.
 */
export function readSharedForm(form: FormData): string | null {
  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value.trim() : ''
  }
  const title = field('title')
  const text = field('text')
  const joined = title !== '' && !text.includes(title) ? `${title}\n${text}` : text
  const result = joined.trim().slice(0, SHARED_TEXT_MAX_LENGTH)
  return result === '' ? null : result
}

/**
 * O compartilhar do Android chega sem referrer (ou com `about:client`, que é
 * o referrer "do próprio cliente" pela especificação). Um formulário de outro site
 * que posta em /compartilhar traz o endereço dele (a não ser que o esconda):
 * esse não é guardado. É uma barreira a mais, não a única: o texto recebido só
 * vira prévia lida pelo parser local, marcada como compartilhada, e nada é
 * gravado sem o toque em Lançar.
 */
export function acceptsShareFrom(referrer: string, origin: string): boolean {
  if (referrer === '' || referrer === 'about:client') return true
  try {
    return new URL(referrer).origin === origin
  } catch {
    return false
  }
}

const isFresh = (item: SharedItem, now: number) =>
  now - item.at >= 0 && now - item.at <= SHARE_TTL_MS

function parseItem(raw: unknown): SharedItem | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { text, at } = raw as { text?: unknown; at?: unknown }
  if (typeof text !== 'string' || typeof at !== 'number') return null
  return { text: text.slice(0, SHARED_TEXT_MAX_LENGTH), at }
}

/** Service worker: guarda o texto (substitui o anterior). */
export async function stashShared(caches: CacheStorage, text: string, now: number): Promise<void> {
  const cache = await caches.open(SHARE_CACHE)
  const item: SharedItem = { text, at: now }
  await cache.put(SHARE_CACHE_KEY, new Response(JSON.stringify(item)))
}

/** Service worker, ao ativar: apaga o que passou da validade. */
export async function purgeStaleShared(caches: CacheStorage, now: number): Promise<void> {
  const cache = await caches.open(SHARE_CACHE)
  const res = await cache.match(SHARE_CACHE_KEY)
  if (res === undefined) return
  const item = parseItem(await res.json().catch(() => null))
  if (item === null || !isFresh(item, now)) await cache.delete(SHARE_CACHE_KEY)
}

/**
 * App, ao abrir: tira o texto do Cache (e apaga lá na hora) e põe no
 * sessionStorage, que sobrevive ao login. Sem Cache (navegador sem service
 * worker), não faz nada.
 */
export async function captureShared(
  caches: CacheStorage | undefined,
  storage: KeyValueStore,
  now: number,
): Promise<void> {
  if (caches === undefined) return
  const cache = await caches.open(SHARE_CACHE)
  const res = await cache.match(SHARE_CACHE_KEY)
  if (res === undefined) return
  await cache.delete(SHARE_CACHE_KEY)
  const item = parseItem(await res.json().catch(() => null))
  if (item === null || !isFresh(item, now)) return
  storage.setItem(SHARE_STORAGE_KEY, JSON.stringify(item))
}

export type PendingShare =
  { state: 'none' } | { state: 'fresh'; text: string } | { state: 'expired' }

/** Lê sem apagar (a tela de login só avisa). */
export function peekShared(storage: KeyValueStore, now: number): PendingShare {
  const raw = storage.getItem(SHARE_STORAGE_KEY)
  if (raw === null) return { state: 'none' }
  let item: SharedItem | null
  try {
    item = parseItem(JSON.parse(raw))
  } catch {
    item = null
  }
  if (item === null || !isFresh(item, now)) return { state: 'expired' }
  return { state: 'fresh', text: item.text }
}

export function clearShared(storage: KeyValueStore): void {
  storage.removeItem(SHARE_STORAGE_KEY)
}

/**
 * Apaga o texto vencido (ou ilegível) do sessionStorage. Devolve em quantos
 * ms o que está lá vence, para agendar a próxima limpeza; null se não há nada.
 */
export function dropExpiredShared(storage: KeyValueStore, now: number): number | null {
  const raw = storage.getItem(SHARE_STORAGE_KEY)
  if (raw === null) return null
  let item: SharedItem | null
  try {
    item = parseItem(JSON.parse(raw))
  } catch {
    item = null
  }
  if (item === null || !isFresh(item, now)) {
    clearShared(storage)
    return null
  }
  return item.at + SHARE_TTL_MS - now + 1
}
