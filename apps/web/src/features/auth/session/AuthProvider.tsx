/**
 * Estado da sessão para a interface inteira.
 *
 * Junta o retrato do servidor (gateway.loadSession) com o estado do fluxo que
 * só existe no navegador (códigos recém-gerados, recuperação de senha em
 * andamento) e calcula o passo com deriveAuthStep. Telas não decidem rota:
 * mudam o estado e o StepGate leva ao passo certo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { clearRuntimeCaches } from '../../../lib/clearRuntimeCaches.ts'
import { forgetPendingConsent } from '../../connect/pendingConsent.ts'
import { forgetPendingShare } from '../../share/pendingShare.ts'
import type { AuthGateway, SessionData } from '../data/authGateway.ts'
import { deriveAuthStep } from '../domain/authStep.ts'
import { ok, type Result } from '../domain/errors.ts'
import { AuthContext, type AuthContextValue, type SignOutNotice } from './authContext.ts'
import { useIdleLogout } from './useIdleLogout.ts'

export function AuthProvider({ gateway, children }: { gateway: AuthGateway; children: ReactNode }) {
  const [session, setSession] = useState<SessionData | null>(null)
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<readonly string[] | null>(null)
  const [recoveryCodesReturnTo, setRecoveryCodesReturnTo] = useState<string | null>(null)
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [notice, setNotice] = useState<SignOutNotice | null>(null)
  const requestId = useRef(0)
  const wasSignedIn = useRef(false)

  const applySession = useCallback((id: number, next: SessionData) => {
    // Só a resposta mais recente vale (duas atualizações podem se cruzar).
    if (id !== requestId.current) return
    setSession(next)
    // A sessão caiu sem passar pelo Sair (outra aba, revogada, vencida): o
    // texto compartilhado que esperava sai junto. Quem abre o app deslogado
    // não perde o texto que acabou de compartilhar.
    // O pedido do Claude também: a próxima pessoa a entrar não o herda.
    if (wasSignedIn.current && !next.signedIn) {
      forgetPendingShare()
      forgetPendingConsent()
    }
    wasSignedIn.current = next.signedIn
    if (!next.signedIn) {
      // Qualquer saída limpa o cache do aparelho: botão Sair, outra aba,
      // conta excluída, sessão revogada ou vencida (ADR 0013).
      void clearRuntimeCaches()
      setPendingRecoveryCodes(null)
      setRecoveryCodesReturnTo(null)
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
      try {
        await gateway.signOut(scope)
      } finally {
        // Mesmo se o servidor não responder, o aparelho fica limpo, inclusive
        // de um texto compartilhado que ainda não virou lançamento.
        forgetPendingShare()
        forgetPendingConsent()
        await clearRuntimeCaches()
      }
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
      recoveryCodesReturnTo,
      notice,
      refresh,
      showRecoveryCodes: (codes, returnTo) => {
        setPendingRecoveryCodes(codes)
        setRecoveryCodesReturnTo(returnTo ?? null)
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
    [gateway, session, step, pendingRecoveryCodes, recoveryCodesReturnTo, notice, refresh, signOut],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}
