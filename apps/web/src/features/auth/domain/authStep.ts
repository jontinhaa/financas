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
  transactions: '/lancamentos',
  newTransaction: '/lancamentos/novo',
  transaction: '/lancamentos/:id',
  accounts: '/contas',
  categories: '/categorias',
  importStatement: '/importar',
  review: '/revisar',
  rules: '/categorias/regras',
  tags: '/categorias/tags',
  cardStatement: '/contas/:id/fatura',
  budget: '/orcamento',
  receivables: '/a-receber',
  alerts: '/avisos',
  beforeBuying: '/antes-de-comprar',
  recurring: '/contas-que-voltam',
  xray: '/raio-x',
  closing: '/fechamento',
  /**
   * Painéis e retrospectiva (plano dos painéis, fatia 20). A rota e a
   * liberação no passo `ready` entram junto com as telas, na fatia 20b.
   */
  panels: '/paineis',
  wrapped: '/retrospectiva',
  /** Aprovação do conector do Claude (fatia 19); o caminho é o do config do Auth. */
  oauthConsent: '/oauth/consent',
} as const

/** Painel do mês na tela inicial ("AAAA-MM"). */
export function homePath(month: string): string {
  return `${PATHS.home}?mes=${encodeURIComponent(month)}`
}

/** Fechamento de um mês que acabou ("AAAA-MM"), ADR 0028. */
export function closingPath(month: string): string {
  return `${PATHS.closing}?mes=${encodeURIComponent(month)}`
}

/** Tetos do orçamento a partir de um mês ("AAAA-MM"). */
export function budgetPath(month: string): string {
  return `${PATHS.budget}?mes=${encodeURIComponent(month)}`
}

/** Lista de lançamentos de um mês ("AAAA-MM"). */
export function transactionsPath(month: string): string {
  return `${PATHS.transactions}?mes=${encodeURIComponent(month)}`
}

/** Caminho da tela de edição de um lançamento. */
export function transactionPath(id: string): string {
  return PATHS.transaction.replace(':id', encodeURIComponent(id))
}

/** Fatura de um cartão; sem mês, a fatura que importa hoje. */
export function cardStatementPath(accountId: string, month?: string): string {
  const path = PATHS.cardStatement.replace(':id', encodeURIComponent(accountId))
  return month === undefined ? path : `${path}?mes=${encodeURIComponent(month)}`
}

/** Abertas em qualquer passo: o link do e-mail e a política de privacidade. */
const ALWAYS_OPEN: readonly string[] = [PATHS.confirm, PATHS.privacy]

const ALLOWED: Record<Exclude<AuthStep, 'loading' | 'error'>, readonly string[]> = {
  signed_out: [PATHS.signIn, PATHS.signUp, PATHS.checkEmail, PATHS.forgotPassword],
  challenge_mfa: [PATHS.challenge, PATHS.useRecoveryCode],
  enroll_mfa: [PATHS.enroll],
  reset_password: [PATHS.resetPassword],
  save_recovery_codes: [PATHS.recoveryCodes],
  accept_policy: [PATHS.acceptPolicy],
  ready: [
    PATHS.home,
    PATHS.settings,
    PATHS.transactions,
    PATHS.newTransaction,
    PATHS.transaction,
    PATHS.accounts,
    PATHS.categories,
    PATHS.importStatement,
    PATHS.review,
    PATHS.rules,
    PATHS.tags,
    PATHS.cardStatement,
    PATHS.budget,
    PATHS.receivables,
    PATHS.alerts,
    PATHS.beforeBuying,
    PATHS.recurring,
    PATHS.xray,
    PATHS.closing,
    PATHS.panels,
    PATHS.wrapped,
    PATHS.oauthConsent,
  ],
}

/** Casa um caminho com um padrão em que `:nome` vale qualquer segmento não vazio. */
export function matchesPath(pattern: string, pathname: string): boolean {
  const want = pattern.split('/')
  const got = pathname.split('/')
  if (want.length !== got.length) return false
  return want.every((segment, i) => {
    const actual = got[i] ?? ''
    return segment.startsWith(':') ? actual !== '' : segment === actual
  })
}

function isAllowed(allowed: readonly string[], pathname: string): boolean {
  return allowed.some((pattern) => matchesPath(pattern, pathname))
}

export function isAlwaysOpen(pathname: string): boolean {
  return ALWAYS_OPEN.includes(pathname)
}

/**
 * Para onde levar a pessoa, ou null se ela pode ficar onde está.
 * A primeira rota da lista de cada passo é o destino padrão.
 * `recoveryCodesReturnTo`: quem gerou códigos novos a partir de outra tela
 * (Ajustes) volta para ela ao sair da tela dos códigos, e não para o Início.
 * `consentPending`: o Claude espera a aprovação (fatia 19); ao terminar a
 * entrada (2FA, códigos, política), a pessoa vai para ela, e não para o Início.
 */
export function redirectFor(
  step: AuthStep,
  pathname: string,
  recoveryCodesReturnTo: string | null = null,
  consentPending = false,
): string | null {
  // Carregando ou com erro: a pessoa fica onde está (o StepGate mostra o aviso).
  if (step === 'loading' || step === 'error' || ALWAYS_OPEN.includes(pathname)) return null
  const allowed = ALLOWED[step]
  if (isAllowed(allowed, pathname)) return null
  if (
    pathname === PATHS.recoveryCodes &&
    recoveryCodesReturnTo !== null &&
    isAllowed(allowed, recoveryCodesReturnTo)
  ) {
    return recoveryCodesReturnTo
  }
  if (step === 'ready' && consentPending) return PATHS.oauthConsent
  return allowed[0] ?? PATHS.signIn
}
