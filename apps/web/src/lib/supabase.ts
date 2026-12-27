import { createClient } from '@supabase/supabase-js'

import type { Database } from '@financas/app-data/lib/database.types.ts'
import { readEnv } from './env.ts'
import type { AppSupabaseClient } from '@financas/app-data/lib/supabaseTypes.ts'

export type { AppSupabaseClient }

/**
 * Cliente único do Supabase no navegador.
 * - flowType 'pkce': o padrão mais seguro para SPA.
 * - detectSessionInUrl desligado: os links de e-mail usam token_hash e são
 *   tratados explicitamente na rota /auth/confirm (verifyOtp).
 */
export function createSupabase(): AppSupabaseClient {
  const env = readEnv()
  return createClient<Database>(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
}
