import type { Database } from '@financas/app-data/lib/database.types.ts'
import type { AppSupabaseClient } from '@financas/app-data/lib/supabaseTypes.ts'
import { createClient } from '@supabase/supabase-js'
import { AppState } from 'react-native'

import { sessionStorage } from './deviceStorage.ts'
import { fetchWithTimeout } from './fetchWithTimeout.ts'

/** Cliente único do app. As mesmas escolhas do site, com a sessão cifrada no aparelho. */
export function createSupabase(server: { url: string; key: string }): AppSupabaseClient {
  const client = createClient<Database>(server.url, server.key, {
    global: { fetch: fetchWithTimeout as typeof fetch },
    auth: {
      flowType: 'pkce',
      storage: sessionStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
  // Em segundo plano o relógio para: renovar só com o app na frente.
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void client.auth.startAutoRefresh()
    else void client.auth.stopAutoRefresh()
  })
  return client
}
