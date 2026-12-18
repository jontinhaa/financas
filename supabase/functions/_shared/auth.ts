/**
 * Identidade de quem chama a função, a partir do JWT do Supabase Auth.
 *
 * As claims vêm de auth.getClaims(), que confere a assinatura do token. Mesmo
 * assim, elas são validadas com Zod: a função só confia no formato que conhece.
 */
import { z } from 'zod'

const amrEntrySchema = z.object({ method: z.string(), timestamp: z.number() })

export const claimsSchema = z.object({
  sub: z.uuid(),
  email: z.string().optional(),
  aal: z.enum(['aal1', 'aal2']),
  amr: z.array(amrEntrySchema).default([]),
  session_id: z.string().optional(),
  /** Só nos tokens que o servidor OAuth emite para um app (o conector do Claude, ADR 0030). */
  client_id: z.string().optional(),
})

export type Claims = z.infer<typeof claimsSchema>

/**
 * Token emitido pelo servidor OAuth para um app (o conector do Claude). Só a
 * função mcp aceita esse token; as outras recusam, mesmo que um dia ele saia
 * aal2 (ADR 0030).
 */
export function isAppToken(claims: Claims): boolean {
  return claims.client_id !== undefined
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('Authorization') ?? ''
  const match = /^Bearer\s+(\S+)$/i.exec(header)
  return match?.[1] ?? null
}

/**
 * Segundos desde a última verificação TOTP desta sessão, ou null se a sessão
 * não passou por TOTP. Usado para exigir confirmação recente em ações graves.
 */
export function secondsSinceTotp(claims: Claims, nowSeconds: number): number | null {
  const totp = claims.amr.filter((entry) => entry.method === 'totp')
  if (totp.length === 0) return null
  const latest = Math.max(...totp.map((entry) => entry.timestamp))
  return nowSeconds - latest
}
