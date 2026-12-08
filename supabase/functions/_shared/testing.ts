/** Utilitários de teste das funções (sem rede). */
import type { Claims } from './auth.ts'

export const ORIGIN = 'http://localhost:5173'
export const USER_ID = '0b8f3d6e-2c1a-4f5e-9d7b-1a2b3c4d5e6f'

export function claims(overrides: Partial<Claims> = {}): Claims {
  return { sub: USER_ID, email: 'ana@exemplo.test', aal: 'aal2', amr: [], ...overrides }
}

export function post(body: unknown, token: string | null = 'token-valido'): Request {
  const headers = new Headers({ 'Content-Type': 'application/json', Origin: ORIGIN })
  if (token !== null) headers.set('Authorization', `Bearer ${token}`)
  return new Request('http://localhost/fn', { method: 'POST', headers, body: JSON.stringify(body) })
}

export async function errorCode(res: Response): Promise<string | undefined> {
  const json = (await res.json()) as { error?: { code?: string } }
  return json.error?.code
}

export function assertEquals<T>(actual: T, expected: T, message?: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message ?? 'diferente'}: esperado ${JSON.stringify(expected)}, veio ${JSON.stringify(actual)}`,
    )
  }
}
