/**
 * Erros do domínio de autenticação. A camada de dados traduz os códigos do
 * Supabase para estes; a interface só conhece estes e mostra as mensagens.
 */
export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'weak_password'
  | 'same_password'
  | 'signup_closed'
  | 'invalid_code'
  | 'link_invalid'
  | 'insufficient_aal'
  | 'reauth_required'
  | 'recent_login_required'
  | 'email_mismatch'
  | 'rate_limited'
  | 'network'
  | 'unknown'

/**
 * Textos em pt-BR, curtos e com o próximo passo (tom do AGENTS.md).
 * Login, cadastro e "esqueci a senha" nunca dizem se o e-mail existe.
 */
export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {
  invalid_credentials: 'E-mail ou senha não conferem. Confira e tente de novo.',
  email_not_confirmed: 'Falta confirmar o e-mail. Procure o link na sua caixa de entrada.',
  weak_password: 'Essa senha não passa na regra. Veja a lista abaixo do campo.',
  same_password: 'A senha nova precisa ser diferente da atual.',
  signup_closed: 'Cadastro fechado nesta instância. Peça um convite a quem administra.',
  invalid_code: 'Código não confere. Confira e tente de novo.',
  link_invalid: 'Esse link venceu ou já foi usado. Peça um novo.',
  insufficient_aal: 'Confirme o código do app autenticador para continuar.',
  reauth_required: 'Por segurança, confirme o código do app autenticador de novo.',
  recent_login_required:
    'Por segurança, a troca de senha pede um login recente. Saia, entre de novo e troque.',
  email_mismatch: 'O e-mail digitado não é o desta conta.',
  rate_limited: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
  network: 'Sem conexão com o servidor. Confira a internet e tente de novo.',
  unknown: 'Algo deu errado do nosso lado. Tente de novo em instantes.',
}

/** "Sair de todos os aparelhos" sem a confirmação do servidor: este também continua dentro. */
export const SIGN_OUT_EVERYWHERE_FAILED =
  'O servidor não confirmou, então os outros aparelhos continuam conectados. Confira a internet e tente de novo.'

export type Result<T> = { ok: true; value: T } | { ok: false; error: AuthErrorCode }

export const ok = <T>(value: T): Result<T> => ({ ok: true, value })
export const fail = <T>(error: AuthErrorCode): Result<T> => ({ ok: false, error })

/** Lotes de códigos de recuperação por janela (igual a regenerate_recovery_codes no banco). */
export const RECOVERY_REGEN_LIMIT = 5
const HOUR_MS = 3_600_000

/**
 * Fim da janela do limite de geração de códigos. O banco conta em janelas
 * fixas de 1 hora alinhadas à hora cheia (private.rate_limit_hit), então a
 * próxima geração libera na virada da hora.
 */
export function recoveryRegenWindowEnd(now: Date): Date {
  return new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS + HOUR_MS)
}

const hourFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * Falhou ao trocar um lote que já valia. Sem resposta, não dá para saber se o servidor chegou
 * a apagar os antigos: a pessoa não pode sair confiando neles.
 */
export function recoveryRegenMessage(code: AuthErrorCode, now: Date): string {
  if (code === 'rate_limited') return recoveryRegenLimitMessage(now)
  if (code === 'network')
    return 'Sem conexão com o servidor. Os códigos antigos podem ter parado de valer: quando a internet voltar, gere de novo.'
  return AUTH_ERROR_MESSAGES[code]
}

/** Texto do limite de lotes, com o horário em que libera no relógio do aparelho. */
export function recoveryRegenLimitMessage(now: Date): string {
  const at = hourFormat.format(recoveryRegenWindowEnd(now))
  return `Você já gerou ${RECOVERY_REGEN_LIMIT} lotes de códigos nesta hora. Dá para gerar de novo às ${at}. Os códigos que você já guardou continuam valendo.`
}
