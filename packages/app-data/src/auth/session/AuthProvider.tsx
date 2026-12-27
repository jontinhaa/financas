/**
 * Estado da sessão para a interface inteira.
 *
 * Junta o retrato do servidor (gateway.loadSession) com o estado do fluxo que
 * só existe no aparelho (códigos recém-gerados, recuperação de senha em
 * andamento) e calcula o passo com deriveAuthStep. Telas não decidem rota:
 * mudam o estado e o StepGate leva ao passo certo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { AuthGateway, SessionData } from '../data/authGateway.ts'
import { deriveAuthStep } from '../domain/authStep.ts'
import { fail, ok, type Result } from '../domain/errors.ts'
import { AuthContext, type AuthContextValue, type SignOutNotice } from './authContext.ts'

/** O que só o aparelho sabe fazer. O site e o app entregam cada um o seu. */
export interface AuthDevice {
  /** Esquece o que ficou esperando a pessoa entrar (texto compartilhado, pedido do Claude). */
  forgetPending: () => void
  /**
   * Apaga o que foi guardado no aparelho em nome da pessoa. `signed_out`: ela
   * escolheu sair, vai tudo. `session_lost`: a sessão caiu sozinha (vencida,
   * revogada ou parada por muito tempo); o app pode guardar o que ainda não subiu para a mesma pessoa.
   */
  clearLocalData: (why: 'signed_out' | 'session_lost') => Promise<void>
  /** Hook que chama `onIdle` depois de um tempo sem uso. Sempre o mesmo entre renders. */
  useIdle: (enabled: boolean, onIdle: () => void) => void
}

export function AuthProvider({
  gateway,
  device,
  children,
}: {
  gateway: AuthGateway
  device: AuthDevice
  children: ReactNode
}) {
  const [session, setSession] = useState<SessionData | null>(null)
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<readonly string[] | null>(null)
  const [recoveryCodesReturnTo, setRecoveryCodesReturnTo] = useState<string | null>(null)
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [notice, setNotice] = useState<SignOutNotice | null>(null)
  const requestId = useRef(0)
  const wasSignedIn = useRef(false)

  const applySession = useCallback(
    (id: number, next: SessionData) => {
      // Só a resposta mais recente vale (duas atualizações podem se cruzar).
      if (id !== requestId.current) return
      setSession(next)
      // A sessão caiu sem passar pelo Sair (outra aba, revogada, vencida): o
      // texto compartilhado que esperava sai junto. Quem abre o app deslogado
      // não perde o texto que acabou de compartilhar.
      // O pedido do Claude também: a próxima pessoa a entrar não o herda.
      if (wasSignedIn.current && !next.signedIn) {
        device.forgetPending()
      }
      wasSignedIn.current = next.signedIn
      if (!next.signedIn) {
        // Qualquer saída limpa o cache do aparelho: botão Sair, outra aba,
        // conta excluída, sessão revogada ou vencida (ADR 0013).
        void device.clearLocalData('session_lost')
        setPendingRecoveryCodes(null)
        setRecoveryCodesReturnTo(null)
        setPasswordRecovery(false)
      }
    },
    [device],
  )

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
    async (scope: 'local' | 'global', why?: SignOutNotice): Promise<Result<void>> => {
      if (scope === 'global') {
        // Sem o servidor, os outros aparelhos continuam dentro. Este também fica, para a
        // pessoa saber disso e poder tentar de novo.
        const result = await gateway.signOut('global').catch((): Result<void> => fail('unknown'))
        if (!result.ok) {
          // Recusado, e não sem rede: a sessão daqui pode ter acabado.
          if (result.error !== 'network') await refresh()
          return result
        }
      }
      try {
        if (scope === 'local') await gateway.signOut('local')
      } finally {
        // Mesmo se o servidor não responder, o aparelho fica limpo, inclusive
        // de um texto compartilhado que ainda não virou lançamento.
        device.forgetPending()
        // Parada demais não é a pessoa saindo: o que ainda não subiu espera ela voltar.
        await device.clearLocalData(why === 'idle' ? 'session_lost' : 'signed_out')
      }
      setNotice(why ?? null)
      await refresh()
      return ok(undefined)
    },
    [gateway, refresh, device],
  )

  const onIdle = useCallback(() => {
    void signOut('local', 'idle')
  }, [signOut])
  device.useIdle(session?.signedIn === true, onIdle)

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
