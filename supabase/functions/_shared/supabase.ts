/**
 * Clientes do Supabase usados pelas funções. O cliente admin (chave de serviço)
 * só existe dentro da requisição e nunca sai da função.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { claimsSchema, type Claims } from './auth.ts'

function env(name: string): string {
  const value = Deno.env.get(name)
  if (value === undefined || value === '') throw new Error(`variável ${name} ausente`)
  return value
}

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } } as const

export function adminClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), NO_SESSION)
}

/** Confere o JWT e devolve as claims validadas, ou null se o token não vale. */
export async function verifyToken(token: string): Promise<Claims | null> {
  const client = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), NO_SESSION)
  const { data, error } = await client.auth.getClaims(token)
  if (error !== null || data === null) return null
  const parsed = claimsSchema.safeParse(data.claims)
  return parsed.success ? parsed.data : null
}

/** Cliente com o token da pessoa: a RLS e o require_aal2() do banco valem. */
export function userClient(token: string): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    ...NO_SESSION,
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
}
