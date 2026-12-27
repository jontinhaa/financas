/**
 * Porta da autenticação (arquitetura de portas e adaptadores).
 *
 * A interface depende só desta interface, nunca do Supabase direto. O adaptador
 * real é supabaseAuthGateway.ts; os testes de componente usam um falso, sem rede.
 * Todo método devolve Result: erro esperado é valor, não exceção.
 */
import type { AssuranceLevel } from '../domain/authStep.ts'
import type { Result } from '../domain/errors.ts'

export interface VerifiedFactor {
  id: string
  createdAt: string
}

export interface SessionData {
  signedIn: boolean
  /**
   * Há sessão, mas o retrato não veio inteiro (rede, servidor fora). Não é
   * "deslogado": a tela oferece tentar de novo sem perder o que está em memória.
   */
  loadFailed: boolean
  email: string | null
  currentLevel: AssuranceLevel | null
  verifiedFactors: readonly VerifiedFactor[]
  /** Só conhecido em aal2. */
  recoveryCodesRemaining: number | null
  /** Só conhecido em aal2. */
  hasCurrentConsent: boolean | null
}

export interface TotpEnrollment {
  factorId: string
  /** data:image/svg+xml gerado pelo Auth; exibido em <img>, nunca como HTML. */
  qrCode: string
  /** Segredo em base32 para digitar à mão no app autenticador. */
  secret: string
  /** otpauth://… para abrir direto no app autenticador do mesmo aparelho. */
  uri: string
}

export interface SecurityEvent {
  id: string
  event: string
  createdAt: string
}

export type EmailLinkType = 'email' | 'recovery' | 'email_change'

export type AuthChange = 'signed_in' | 'signed_out' | 'password_recovery' | 'other'

export interface AuthGateway {
  loadSession: () => Promise<SessionData>
  onAuthChange: (listener: (change: AuthChange) => void) => () => void

  signIn: (email: string, password: string) => Promise<Result<void>>
  signUp: (email: string, password: string) => Promise<Result<void>>
  resendConfirmation: (email: string) => Promise<Result<void>>
  confirmEmailLink: (tokenHash: string, type: EmailLinkType) => Promise<Result<void>>
  requestPasswordReset: (email: string) => Promise<Result<void>>
  updatePassword: (password: string) => Promise<Result<void>>
  /**
   * `local` sempre sai deste aparelho, com ou sem servidor. `global` só dá certo quando o
   * servidor confirma; sem isso devolve o erro, e esta sessão continua.
   */
  signOut: (scope: 'local' | 'global') => Promise<Result<void>>

  enrollTotp: () => Promise<Result<TotpEnrollment>>
  verifyEnrollment: (factorId: string, code: string) => Promise<Result<void>>
  verifyTotp: (code: string) => Promise<Result<void>>
  useRecoveryCode: (code: string) => Promise<Result<void>>
  /** Gera um lote novo. Ele só passa a valer com confirmRecoveryCodes. */
  regenerateRecoveryCodes: () => Promise<Result<string[]>>
  /** A pessoa guardou o lote recém-gerado: ele passa a valer. */
  confirmRecoveryCodes: () => Promise<Result<void>>

  recordConsent: (policyVersion: string, granted: boolean) => Promise<Result<void>>
  exportData: () => Promise<Result<unknown>>
  deleteAccount: (email: string) => Promise<Result<void>>
  listSecurityEvents: () => Promise<Result<SecurityEvent[]>>
}
