/**
 * callback_data dos botões (ADR 0009 e 0018): só ids opacos, nunca valor nem
 * descrição. Um uuid vira 22 caracteres base64url, e o maior caso
 * ("rk:<lançamento>:<categoria>") fica em 48 bytes, abaixo do limite de 64.
 *
 * O Telegram deixa um cliente modificado mandar qualquer callback_data: o que
 * chega aqui é entrada a validar, e cada id passa pelo filtro por pessoa no
 * banco.
 */

/** p = cartão de lançamento por frase; r = cartão da fila de revisão. */
export type CallbackMode = 'p' | 'r'

/**
 * c = confirmar como está; k = confirmar com a categoria; e = escolher
 * categoria; b = voltar aos botões; u = desfazer; s = pular (revisão).
 */
export type CallbackAction = 'c' | 'k' | 'e' | 'b' | 'u' | 's'

export interface Callback {
  mode: CallbackMode
  action: CallbackAction
  transactionId: string
  /** Só no "k". */
  categoryId: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SHORT = /^[A-Za-z0-9_-]{22}$/

/** uuid → 22 caracteres base64url. */
export function shortId(uuid: string): string {
  const hex = uuid.toLowerCase()
  if (!UUID.test(hex)) throw new RangeError('uuid inválido')
  const bytes = new Uint8Array(16)
  const digits = hex.replaceAll('-', '')
  for (let i = 0; i < 16; i++) bytes[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16)
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/** 22 caracteres base64url → uuid, ou null. */
export function fromShortId(short: string): string | null {
  if (!SHORT.test(short)) return null
  let binary: string
  try {
    binary = atob(`${short.replaceAll('-', '+').replaceAll('_', '/')}==`)
  } catch {
    return null
  }
  if (binary.length !== 16) return null
  const hex = [...binary].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function encodeCallback(callback: Callback): string {
  const parts = [`${callback.mode}${callback.action}`, shortId(callback.transactionId)]
  if (callback.categoryId !== null) parts.push(shortId(callback.categoryId))
  return parts.join(':')
}

const ACTIONS: Record<CallbackMode, readonly CallbackAction[]> = {
  p: ['c', 'k', 'e', 'b', 'u'],
  r: ['c', 'k', 'e', 'b', 's'],
}

export function decodeCallback(data: string | undefined): Callback | null {
  if (data === undefined || data.length > 64) return null
  const [head, tx, category, ...rest] = data.split(':')
  if (head === undefined || head.length !== 2 || tx === undefined || rest.length > 0) return null
  const mode = head[0]
  const action = head[1]
  if (mode !== 'p' && mode !== 'r') return null
  const allowed: readonly string[] = ACTIONS[mode]
  if (action === undefined || !allowed.includes(action)) return null
  const transactionId = fromShortId(tx)
  if (transactionId === null) return null
  const needsCategory = action === 'k'
  if (needsCategory !== (category !== undefined)) return null
  const categoryId = category === undefined ? null : fromShortId(category)
  if (needsCategory && categoryId === null) return null
  return { mode, action: action as CallbackAction, transactionId, categoryId }
}

/**
 * Botões da geladeira (ADR 0026): modo "w" + ação + o id do desejo.
 * q = ainda quero; g = desisti; c = comprei; v = ver se cabe; u = desfazer
 * (logo depois de guardar).
 */
export type WishAction = 'q' | 'g' | 'c' | 'v' | 'u'

export interface WishCallback {
  action: WishAction
  wishId: string
}

const WISH_ACTIONS: readonly string[] = ['q', 'g', 'c', 'v', 'u']

export function encodeWishCallback(callback: WishCallback): string {
  return `w${callback.action}:${shortId(callback.wishId)}`
}

export function decodeWishCallback(data: string | undefined): WishCallback | null {
  if (data === undefined || data.length > 64) return null
  const [head, id, ...rest] = data.split(':')
  if (head === undefined || head.length !== 2 || head[0] !== 'w' || id === undefined) return null
  if (rest.length > 0) return null
  const action = head[1]
  if (action === undefined || !WISH_ACTIONS.includes(action)) return null
  const wishId = fromShortId(id)
  if (wishId === null) return null
  return { action: action as WishAction, wishId }
}
