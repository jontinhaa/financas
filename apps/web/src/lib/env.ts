import { z } from 'zod'

/**
 * Variáveis públicas do app, validadas na partida. Só entram aqui valores que
 * podem ir para o navegador (prefixo VITE_). Segredo nunca (AGENTS.md).
 */
const envSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
})

export type AppEnv = z.infer<typeof envSchema>

/**
 * E-mail do responsável pela instância (controlador, na LGPD), mostrado na
 * política de privacidade. Opcional: sem ele, a política aponta o caminho genérico.
 */
export function readPrivacyContact(
  source: Record<string, unknown> = import.meta.env,
): string | null {
  const parsed = z.email().safeParse(source.VITE_PRIVACY_CONTACT)
  return parsed.success ? parsed.data : null
}

export function readEnv(source: Record<string, unknown> = import.meta.env): AppEnv {
  const parsed = envSchema.safeParse(source)
  if (!parsed.success) {
    throw new Error(
      'Configuração ausente: copie .env.example para .env na raiz do repositório e preencha VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY.',
    )
  }
  return parsed.data
}
