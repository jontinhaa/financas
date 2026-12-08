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

export type Result<T> = { ok: true; value: T } | { ok: false; error: AuthErrorCode }

export const ok = <T>(value: T): Result<T> => ({ ok: true, value })
export const fail = <T>(error: AuthErrorCode): Result<T> => ({ ok: false, error })
