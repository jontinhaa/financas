/**
 * Segredos de servidor para servidor (pg_cron → monitors, Telegram → telegram).
 * Segredo ausente ou curto demais é tratado como ausente: a função recusa tudo
 * (falha fechada).
 */

/** Tamanho mínimo de um segredo configurado. */
export const MIN_SECRET_LENGTH = 16

export function usableSecret(secret: string | undefined): secret is string {
  return secret !== undefined && secret.length >= MIN_SECRET_LENGTH
}

const encoder = new TextEncoder()

/** Compara em tempo constante (pelo hash, que tem sempre o mesmo tamanho). */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(given)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}
