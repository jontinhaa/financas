import { createContext } from 'react'

import type { AuthGateway, SessionData } from '../data/authGateway.ts'
import type { AuthStep } from '../domain/authStep.ts'
import type { Result } from '../domain/errors.ts'

/** Aviso mostrado na tela de entrada depois de uma saída. */
export type SignOutNotice = 'idle' | 'account_deleted' | 'signed_out_everywhere'

export interface AuthContextValue {
  gateway: AuthGateway
  session: SessionData | null
  step: AuthStep
  pendingRecoveryCodes: readonly string[] | null
  /** Tela para onde voltar depois de guardar os códigos (null = Início). */
  recoveryCodesReturnTo: string | null
  notice: SignOutNotice | null
  refresh: () => Promise<void>
  /** Mostra um lote novo. `returnTo`: tela para onde voltar depois do "Guardei". */
  showRecoveryCodes: (codes: readonly string[], returnTo?: string) => void
  /** Confirma no servidor que a pessoa guardou o lote e segue o fluxo. */
  finishRecoveryCodes: () => Promise<Result<void>>
  startPasswordRecovery: () => void
  finishPasswordRecovery: () => void
  /** No `global`, o erro diz que o servidor não confirmou e que ninguém saiu. */
  signOut: (scope: 'local' | 'global', notice?: SignOutNotice) => Promise<Result<void>>
  clearNotice: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
