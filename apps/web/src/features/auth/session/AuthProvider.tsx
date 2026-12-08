/**
 * Estado da sessão para a interface inteira.
 *
 * Junta o retrato do servidor (gateway.loadSession) com o estado do fluxo que
 * só existe no navegador (códigos recém-gerados, recuperação de senha em
 * andamento) e calcula o passo com deriveAuthStep. Telas não decidem rota:
 * mudam o estado e o StepGate leva ao passo certo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { AuthGateway, SessionData } from '../data/authGateway.ts'
import { deriveAuthStep } from '../domain/authStep.ts'
import { ok, type Result } from '../domain/errors.ts'
import { AuthContext, type AuthContextValue, type SignOutNotice } from './authContext.ts'
import { useIdleLogout } from './useIdleLogout.ts'

export function AuthProvider({ gateway, children }: { gateway: AuthGateway; children: ReactNode }) {
  const [session, setSession] = useState<SessionData | null>(null)
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<readonly string[] | null>(null)
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [notice, setNotice] = useState<SignOutNotice | null>(null)
  const requestId = useRef(0)

  const applySession = useCallback((id: number, next: SessionData) => {
    // Só a resposta mais recente vale (duas atualizações podem se cruzar).
    if (id !== requestId.current) return
    setSession(next)
    if (!next.signedIn) {
      setPendingRecoveryCodes(null)
      setPasswordRecovery(false)
    }
  }, [])

  const refresh = useCallback(async () => {
    const id = ++requestId.current
    applySession(id, await gateway.loadSession())
  }, [gateway, applySession])

  useEffect(() => {
    const id = ++requestId.current
    void gateway.loadSession().then((next) => {
      applySession(id, next)
    })
    return gateway.onAuthChange((change) => {
      if (change === 'password_recovery') setPasswordRecovery(true)
      void refresh()
    })
  }, [gateway, refresh, applySession])

  const signOut = useCallback(
    async (scope: 'local' | 'global', why?: SignOutNotice) => {
      await gateway.signOut(scope)
      setNotice(why ?? null)
      await refresh()
    },
    [gateway, refresh],
  )

  const onIdle = useCallback(() => {
    void signOut('local', 'idle')
  }, [signOut])
  useIdleLogout(session?.signedIn === true, onIdle)

  const step = deriveAuthStep({
    status: session === null ? 'loading' : session.signedIn ? 'signed_in' : 'signed_out',
    loadFailed: session?.loadFailed ?? false,
    currentLevel: session?.currentLevel ?? null,
    hasVerifiedFactor: (session?.verifiedFactors.length ?? 0) > 0,
    passwordRecovery,
    recoveryCodesRemaining: session?.recoveryCodesRemaining ?? null,
    pendingRecoveryCodes,
    hasCurrentConsent: session?.hasCurrentConsent ?? null,
  })

  const value = useMemo<AuthContextValue>(
    () => ({
      gateway,
      session,
      step,
      pendingRecoveryCodes,
      notice,
      refresh,
      showRecoveryCodes: (codes) => {
        setPendingRecoveryCodes(codes)
      },
      finishRecoveryCodes: async (): Promise<Result<void>> => {
        // Só agora o lote vale no servidor. Se a pessoa fechar a aba antes, o
        // servidor continua com 0 códigos e o app gera outro lote na volta.
        const result = await gateway.confirmRecoveryCodes()
        if (!result.ok) return result
        // Primeiro a sessão (que tira a pessoa desta tela), depois os códigos:
        // na ordem inversa, a tela ficaria um instante sem lote e geraria outro.
        await refresh()
        setPendingRecoveryCodes(null)
        return ok(undefined)
      },
      startPasswordRecovery: () => {
        setPasswordRecovery(true)
      },
      finishPasswordRecovery: () => {
        setPasswordRecovery(false)
      },
      signOut,
      clearNotice: () => {
        setNotice(null)
      },
    }),
    [gateway, session, step, pendingRecoveryCodes, notice, refresh, signOut],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}
