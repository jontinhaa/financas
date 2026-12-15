/**
 * Cliente do Supabase do MCP: chave pública + sessão da própria pessoa,
 * guardada fora do repositório (bin/sessao.mjs decide onde). Nada de chave
 * secreta nem service role: quem decide o que a pessoa vê é a RLS, que exige
 * o segundo fator (aal2) em toda tabela.
 */
import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js'

import { StoreError, type FinancasStore } from './store.ts'
import { createSupabaseStore, type FinancasClient } from './supabaseStore.ts'

/** Onde a sessão fica gravada. Lida a cada uso: outro processo pode ter renovado o token. */
export interface SessionStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

export const STORAGE_KEY = 'financas-mcp'

export function createFinancasClient(
  url: string,
  publishableKey: string,
  storage: SessionStorage,
): FinancasClient {
  // Sem o schema gerado do app: as linhas são conferidas com Zod no adaptador.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client: FinancasClient = createClient<any, 'public'>(url, publishableKey, {
    auth: {
      storage,
      storageKey: STORAGE_KEY,
      persistSession: true,
      // Sem timer em segundo plano: o token é renovado na hora do uso.
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
  return client
}

/**
 * A porta de dados, só com sessão completa (senha + 2FA). Sem sessão, ou com
 * sessão só de senha, recusa antes de ir ao banco.
 */
export async function openStore(client: FinancasClient): Promise<FinancasStore> {
  let level: string | null
  try {
    // Com autoRefreshToken desligado, a renovação acontece aqui: sem internet,
    // o erro é de rede, não de sessão vencida.
    const { data, error } = await client.auth.getSession()
    if (error !== null && isAuthRetryableFetchError(error)) throw new StoreError('network')
    if (error !== null || data.session === null) throw new StoreError('signed_out')
    const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel()
    level = aal.error === null ? aal.data.currentLevel : null
  } catch (error) {
    if (error instanceof StoreError) throw error
    throw new StoreError('network')
  }
  if (level !== 'aal2') throw new StoreError('signed_out')
  return createSupabaseStore(client)
}
