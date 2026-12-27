/**
 * Adaptador falso da porta AuthGateway, em memória, para os testes de tela.
 *
 * Imita as regras que importam do servidor (senha, confirmação de e-mail, 2FA
 * obrigatório, códigos de uso único, anti-enumeração) sem rede. Assim os testes
 * percorrem os fluxos inteiros da interface em milissegundos.
 */
import { normalizeRecoveryCode, passwordIssues } from '@financas/core'

import type {
  AuthChange,
  AuthGateway,
  EmailLinkType,
  SecurityEvent,
  SessionData,
  TotpEnrollment,
} from '../auth/data/authGateway.ts'
import { fail, ok, type Result } from '../auth/domain/errors.ts'
import { PRIVACY_POLICY_VERSION } from '../legal/policy.ts'

export const VALID_TOTP = '123456'
export const PASSWORD = 'Senha-Forte-2026' // gitleaks:allow

export interface FakeUser {
  email: string
  password: string
  confirmed: boolean
  factor: 'none' | 'unverified' | 'verified'
  recoveryCodes: string[]
  /** O lote atual foi confirmado ("Guardei"); antes disso ele não vale. */
  codesConfirmed: boolean
  consentVersion: string | null
}

const CODES = [
  'ABCD-EFGH-JK22',
  'ABCD-EFGH-JK23',
  'ABCD-EFGH-JK24',
  'ABCD-EFGH-JK25',
  'ABCD-EFGH-JK26',
  'ABCD-EFGH-JK27',
  'ABCD-EFGH-JK28',
  'ABCD-EFGH-JK29',
  'ABCD-EFGH-JK32',
  'ABCD-EFGH-JK33',
]

export class FakeAuthGateway implements AuthGateway {
  users = new Map<string, FakeUser>()
  current: { email: string; level: 'aal1' | 'aal2' } | null = null
  /** token_hash → e-mail, para simular os links de e-mail. */
  links = new Map<string, { email: string; type: EmailLinkType }>()
  signupClosed = false
  /** O próximo loadSession falha como se a rede tivesse caído. */
  failNextLoad = false
  /** A próxima geração de códigos falha (limite de tentativas). */
  failNextRegenerate = false
  /** O servidor não confirma o "sair de todos". */
  failGlobalSignOut = false
  /** As saídas que valeram, na ordem. */
  signOuts: ('local' | 'global')[] = []
  /** A próxima exclusão de conta pede confirmação do TOTP de novo. */
  requireReauthOnDelete = false
  /** Atraso do loadSession, como a rede real: abre espaço para corridas entre telas. */
  loadDelayMs = 0
  /** Quantos lotes de códigos de recuperação foram gerados. */
  regenerateCalls = 0
  consents: { version: string; granted: boolean }[] = []
  private listeners = new Set<(change: AuthChange) => void>()

  /** Pessoa pronta: confirmada, 2FA ativo, códigos guardados, política aceita. */
  addUser(overrides: Partial<FakeUser> = {}): FakeUser {
    const user: FakeUser = {
      email: 'ana@exemplo.test',
      password: PASSWORD,
      confirmed: true,
      factor: 'verified',
      recoveryCodes: [...CODES],
      codesConfirmed: true,
      consentVersion: PRIVACY_POLICY_VERSION,
      ...overrides,
    }
    this.users.set(user.email, user)
    return user
  }

  private user(): FakeUser | undefined {
    return this.current === null ? undefined : this.users.get(this.current.email)
  }

  private emit(change: AuthChange): void {
    for (const listener of this.listeners) listener(change)
  }

  loadSession = async (): Promise<SessionData> => {
    if (this.loadDelayMs > 0) await new Promise((r) => setTimeout(r, this.loadDelayMs))
    return this.readSession()
  }

  private readSession = (): Promise<SessionData> => {
    const user = this.user()
    if (this.current === null || user === undefined) {
      return Promise.resolve({
        signedIn: false,
        loadFailed: false,
        email: null,
        currentLevel: null,
        verifiedFactors: [],
        recoveryCodesRemaining: null,
        hasCurrentConsent: null,
      })
    }
    if (this.failNextLoad) {
      this.failNextLoad = false
      return Promise.resolve({
        signedIn: true,
        loadFailed: true,
        email: user.email,
        currentLevel: null,
        verifiedFactors: [],
        recoveryCodesRemaining: null,
        hasCurrentConsent: null,
      })
    }
    const aal2 = this.current.level === 'aal2'
    return Promise.resolve({
      signedIn: true,
      loadFailed: false,
      email: user.email,
      currentLevel: this.current.level,
      verifiedFactors:
        user.factor === 'verified' ? [{ id: 'fator-1', createdAt: '2026-12-01T12:00:00Z' }] : [],
      recoveryCodesRemaining: aal2 ? (user.codesConfirmed ? user.recoveryCodes.length : 0) : null,
      hasCurrentConsent: aal2 ? user.consentVersion === PRIVACY_POLICY_VERSION : null,
    })
  }

  onAuthChange = (listener: (change: AuthChange) => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  signIn = (email: string, password: string): Promise<Result<void>> => {
    const user = this.users.get(email)
    if (user?.password !== password) return Promise.resolve(fail('invalid_credentials'))
    if (!user.confirmed) return Promise.resolve(fail('email_not_confirmed'))
    this.current = { email, level: 'aal1' }
    this.emit('signed_in')
    return Promise.resolve(ok(undefined))
  }

  signUp = (email: string, password: string): Promise<Result<void>> => {
    if (this.signupClosed) return Promise.resolve(fail('signup_closed'))
    if (passwordIssues(password).length > 0) return Promise.resolve(fail('weak_password'))
    // E-mail já cadastrado: responde igual, como o Supabase (anti-enumeração).
    if (!this.users.has(email)) {
      this.addUser({
        email,
        password,
        confirmed: false,
        factor: 'none',
        recoveryCodes: [],
        codesConfirmed: false,
        consentVersion: null,
      })
      this.links.set(`confirma-${email}`, { email, type: 'email' })
    }
    return Promise.resolve(ok(undefined))
  }

  resendConfirmation = (): Promise<Result<void>> => Promise.resolve(ok(undefined))

  confirmEmailLink = (tokenHash: string, type: EmailLinkType): Promise<Result<void>> => {
    const link = this.links.get(tokenHash)
    if (link?.type !== type) return Promise.resolve(fail('link_invalid'))
    this.links.delete(tokenHash)
    const user = this.users.get(link.email)
    if (user === undefined) return Promise.resolve(fail('link_invalid'))
    user.confirmed = true
    this.current = { email: user.email, level: 'aal1' }
    this.emit(type === 'recovery' ? 'password_recovery' : 'signed_in')
    return Promise.resolve(ok(undefined))
  }

  requestPasswordReset = (): Promise<Result<void>> => Promise.resolve(ok(undefined))

  updatePassword = (password: string): Promise<Result<void>> => {
    const user = this.user()
    if (user === undefined || this.current === null)
      return Promise.resolve(fail('insufficient_aal'))
    if (user.factor === 'verified' && this.current.level !== 'aal2') {
      return Promise.resolve(fail('insufficient_aal'))
    }
    if (user.password === password) return Promise.resolve(fail('same_password'))
    user.password = password
    return Promise.resolve(ok(undefined))
  }

  signOut = (scope: 'local' | 'global' = 'local'): Promise<Result<void>> => {
    if (scope === 'global' && this.failGlobalSignOut) return Promise.resolve(fail('network'))
    this.signOuts.push(scope)
    this.current = null
    this.emit('signed_out')
    return Promise.resolve(ok(undefined))
  }

  enrollTotp = (): Promise<Result<TotpEnrollment>> => {
    const user = this.user()
    if (user === undefined) return Promise.resolve(fail('insufficient_aal'))
    user.factor = 'unverified'
    return Promise.resolve(
      ok({
        factorId: 'fator-1',
        qrCode: 'data:image/svg+xml;base64,PHN2Zy8+',
        secret: 'JBSWY3DPEHPK3PXP',
        uri: 'otpauth://totp/Fin4n:ana?secret=JBSWY3DPEHPK3PXP&issuer=Fin4n',
      }),
    )
  }

  verifyEnrollment = (_factorId: string, code: string): Promise<Result<void>> => {
    const user = this.user()
    if (user === undefined || this.current === null)
      return Promise.resolve(fail('insufficient_aal'))
    if (code !== VALID_TOTP) return Promise.resolve(fail('invalid_code'))
    user.factor = 'verified'
    this.current.level = 'aal2'
    return Promise.resolve(ok(undefined))
  }

  verifyTotp = (code: string): Promise<Result<void>> => {
    if (this.current === null) return Promise.resolve(fail('insufficient_aal'))
    if (code !== VALID_TOTP) return Promise.resolve(fail('invalid_code'))
    this.current.level = 'aal2'
    return Promise.resolve(ok(undefined))
  }

  useRecoveryCode = (code: string): Promise<Result<void>> => {
    const user = this.user()
    if (user === undefined || this.current === null)
      return Promise.resolve(fail('insufficient_aal'))
    const index = user.recoveryCodes.findIndex((c) => normalizeRecoveryCode(c) === code)
    if (!user.codesConfirmed || index < 0) return Promise.resolve(fail('invalid_code'))
    // Como o servidor: o resto do lote deixa de valer.
    user.recoveryCodes = []
    user.factor = 'none'
    this.current.level = 'aal1'
    return Promise.resolve(ok(undefined))
  }

  regenerateRecoveryCodes = (): Promise<Result<string[]>> => {
    const user = this.user()
    if (user === undefined || this.current?.level !== 'aal2')
      return Promise.resolve(fail('insufficient_aal'))
    if (this.failNextRegenerate) {
      this.failNextRegenerate = false
      return Promise.resolve(fail('rate_limited'))
    }
    this.regenerateCalls += 1
    user.recoveryCodes = [...CODES]
    user.codesConfirmed = false
    return Promise.resolve(ok([...CODES]))
  }

  confirmRecoveryCodes = (): Promise<Result<void>> => {
    const user = this.user()
    if (user === undefined || this.current?.level !== 'aal2')
      return Promise.resolve(fail('insufficient_aal'))
    user.codesConfirmed = true
    return Promise.resolve(ok(undefined))
  }

  recordConsent = (version: string, granted: boolean): Promise<Result<void>> => {
    const user = this.user()
    if (user === undefined || this.current?.level !== 'aal2')
      return Promise.resolve(fail('insufficient_aal'))
    this.consents.push({ version, granted })
    if (granted) user.consentVersion = version
    return Promise.resolve(ok(undefined))
  }

  exportData = (): Promise<Result<unknown>> => Promise.resolve(ok({ format_version: 1 }))

  deleteAccount = (email: string): Promise<Result<void>> => {
    const user = this.user()
    if (user === undefined) return Promise.resolve(fail('insufficient_aal'))
    if (this.requireReauthOnDelete) {
      this.requireReauthOnDelete = false
      return Promise.resolve(fail('reauth_required'))
    }
    if (email.trim().toLowerCase() !== user.email) return Promise.resolve(fail('email_mismatch'))
    this.users.delete(user.email)
    this.current = null
    return Promise.resolve(ok(undefined))
  }

  /** O que a tela Segurança mostra, do mais novo para o mais antigo. */
  securityEvents: SecurityEvent[] = []
  listSecurityEvents = (): Promise<Result<SecurityEvent[]>> =>
    Promise.resolve(ok([...this.securityEvents]))
}
