/**
 * Variáveis públicas do app, validadas na partida. Só entram aqui valores que
 * podem ir para o navegador (prefixo VITE_). Segredo nunca (AGENTS.md).
 *
 * Sem Zod de propósito: este arquivo roda antes da primeira tela, e o Zod
 * pesaria ~24 KB gzip na carga inicial só para conferir três textos.
 */
export interface AppEnv {
  VITE_SUPABASE_URL: string
  VITE_SUPABASE_PUBLISHABLE_KEY: string
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

// Forma geral de e-mail: algo@domínio.tld, sem espaço. Só serve para exibir.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * E-mail do responsável pela instância (controlador, na LGPD), mostrado na
 * política de privacidade. Opcional: sem ele, a política aponta o caminho genérico.
 */
export function readPrivacyContact(
  source: Record<string, unknown> = import.meta.env,
): string | null {
  const value = source.VITE_PRIVACY_CONTACT
  return typeof value === 'string' && EMAIL.test(value.trim()) ? value.trim() : null
}

// Nome de usuário de bot no Telegram: 5 a 32 letras, números ou _, sem o @.
const BOT_USERNAME = /^[A-Za-z0-9_]{5,32}$/

/**
 * Nome do bot do Telegram desta instância (ADR 0018), para montar o link de
 * vínculo. Opcional: sem ele, a tela de Ajustes diz que o bot não está ligado.
 */
export function readTelegramBotUsername(
  source: Record<string, unknown> = import.meta.env,
): string | null {
  const raw = source.VITE_TELEGRAM_BOT_USERNAME
  if (typeof raw !== 'string') return null
  const value = raw.trim().replace(/^@/, '')
  return BOT_USERNAME.test(value) ? value : null
}

/**
 * Chave que nunca pode ir para o navegador: a secreta nova (sb_secret_...) ou
 * a service_role antiga (JWT com role service_role). As duas ignoram a RLS.
 */
export function isServerKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const payload = key.split('.')[1]
  if (payload === undefined) return false
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const json: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')))
    return (
      typeof json === 'object' && json !== null && 'role' in json && json.role === 'service_role'
    )
  } catch {
    return false
  }
}

export function readEnv(source: Record<string, unknown> = import.meta.env): AppEnv {
  const url = source.VITE_SUPABASE_URL
  const key = source.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!isHttpUrl(url) || typeof key !== 'string' || key.length < 20) {
    throw new Error(
      'Configuração ausente: copie .env.example para .env na raiz do repositório e preencha VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY.',
    )
  }
  if (isServerKey(key)) {
    throw new Error(
      'VITE_SUPABASE_PUBLISHABLE_KEY recebeu a chave secreta (service_role) do Supabase. Ela ignora a RLS e não pode ir para o navegador: use a chave publishable (ou anon) e troque a secreta no painel.',
    )
  }
  return { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }
}
