/**
 * Máquina de estados da autenticação (docs/arquitetura.md).
 *
 * Função pura: recebe o retrato da sessão e diz em que passo a pessoa está.
 * As rotas protegidas só abrem no passo `ready`; em qualquer outro passo, o
 * guard (app/StepGate) leva para a tela certa. Ordem das regras = prioridade.
 */
export type AuthStep =
  | 'loading'
  | 'error'
  | 'signed_out'
  | 'challenge_mfa'
  | 'enroll_mfa'
  | 'reset_password'
  | 'save_recovery_codes'
  | 'accept_policy'
  | 'ready'

export type AssuranceLevel = 'aal1' | 'aal2'

export interface AuthSnapshot {
  status: 'loading' | 'signed_out' | 'signed_in'
  /** Há sessão, mas o servidor não respondeu tudo. */
  loadFailed: boolean
  currentLevel: AssuranceLevel | null
  hasVerifiedFactor: boolean
  /** Entrou pelo link de "esqueci a senha" e ainda não definiu a nova. */
  passwordRecovery: boolean
  /** Códigos ainda não usados. null = ainda não dá para saber (só em aal2). */
  recoveryCodesRemaining: number | null
  /** Códigos recém-gerados, à espera de a pessoa confirmar que guardou. */
  pendingRecoveryCodes: readonly string[] | null
  /** Aceitou a versão vigente da política. null = ainda não dá para saber. */
  hasCurrentConsent: boolean | null
}

export function deriveAuthStep(s: AuthSnapshot): AuthStep {
  if (s.status === 'loading') return 'loading'
  if (s.status === 'signed_out') return 'signed_out'
  if (s.loadFailed) return 'error'
  if (s.hasVerifiedFactor && s.currentLevel !== 'aal2') return 'challenge_mfa'
  if (!s.hasVerifiedFactor) return 'enroll_mfa'
  if (s.passwordRecovery) return 'reset_password'
  if (s.pendingRecoveryCodes !== null || s.recoveryCodesRemaining === 0)
    return 'save_recovery_codes'
  if (s.hasCurrentConsent === false) return 'accept_policy'
  if (s.recoveryCodesRemaining === null || s.hasCurrentConsent === null) return 'loading'
  return 'ready'
}

// ----------------------------------------------------------------------------
// Rotas por passo
// ----------------------------------------------------------------------------
export const PATHS = {
  signIn: '/entrar',
  signUp: '/cadastro',
  checkEmail: '/cadastro/confira-email',
  forgotPassword: '/esqueci-senha',
  confirm: '/auth/confirm',
  privacy: '/privacidade',
  challenge: '/2fa/verificar',
  useRecoveryCode: '/2fa/recuperar',
  enroll: '/2fa/ativar',
  recoveryCodes: '/2fa/codigos',
  resetPassword: '/nova-senha',
  acceptPolicy: '/aceitar-politica',
  home: '/',
  settings: '/configuracoes',
} as const

/** Abertas em qualquer passo: o link do e-mail e a política de privacidade. */
const ALWAYS_OPEN: readonly string[] = [PATHS.confirm, PATHS.privacy]

const ALLOWED: Record<Exclude<AuthStep, 'loading' | 'error'>, readonly string[]> = {
  signed_out: [PATHS.signIn, PATHS.signUp, PATHS.checkEmail, PATHS.forgotPassword],
  challenge_mfa: [PATHS.challenge, PATHS.useRecoveryCode],
  enroll_mfa: [PATHS.enroll],
  reset_password: [PATHS.resetPassword],
  save_recovery_codes: [PATHS.recoveryCodes],
  accept_policy: [PATHS.acceptPolicy],
  ready: [PATHS.home, PATHS.settings],
}

export function isAlwaysOpen(pathname: string): boolean {
  return ALWAYS_OPEN.includes(pathname)
}

/**
 * Para onde levar a pessoa, ou null se ela pode ficar onde está.
 * A primeira rota da lista de cada passo é o destino padrão.
 */
export function redirectFor(step: AuthStep, pathname: string): string | null {
  // Carregando ou com erro: a pessoa fica onde está (o StepGate mostra o aviso).
  if (step === 'loading' || step === 'error' || ALWAYS_OPEN.includes(pathname)) return null
  const allowed = ALLOWED[step]
  if (allowed.includes(pathname)) return null
  return allowed[0] ?? PATHS.signIn
}
