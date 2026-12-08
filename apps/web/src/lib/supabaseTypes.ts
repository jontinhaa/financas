import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from './database.types.ts'

/**
 * Cliente do Supabase tipado com o schema gerado. Fica separado de supabase.ts
 * (que lê as variáveis do Vite) para os adaptadores poderem ser usados fora do
 * navegador, como nos testes de integração.
 */
export type AppSupabaseClient = SupabaseClient<Database>
