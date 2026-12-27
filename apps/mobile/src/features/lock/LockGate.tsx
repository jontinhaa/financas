/**
 * Bloqueio do app: ao abrir e ao voltar depois de um tempo fora, pede a digital
 * ou a senha da tela. A sessão continua; só a tela fica coberta.
 */
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { prefs } from '../../lib/deviceStorage.ts'
import { color, space } from '../../theme/tokens.ts'
import { Button } from '../../ui/blocks.tsx'
import { Fingerprint } from '../../ui/icons.ts'
import { Txt } from '../../ui/Txt.tsx'
import { Wordmark } from '../../ui/Wordmark.tsx'
import { useSessionMode } from '../session/SessionRoot.tsx'
import { lastActivity, markActivity, saveActivity } from './activity.ts'
import { isPast, lockAfterMs, readLockAfter } from './idle.ts'
import { LeaveAccount } from '../sync/LeaveAccount.tsx'

/** Preferência do aparelho: quanto tempo fora até pedir a digital. */
export const LOCK_PREF = 'bloquear-depois'

export function LockGate({ children }: { children: ReactNode }) {
  const { isDemo } = useSessionMode()
  const { session } = useAuth()
  const signedIn = session?.signedIn === true && !isDemo
  /** `unknown`: ainda conferindo; a tela fica coberta até saber. */
  const [phase, setPhase] = useState<'unknown' | 'open' | 'locked'>('unknown')
  const asking = useRef(false)
  /** Passou pela tela de entrada nesta abertura: acabou de provar quem é. */
  const sawSignIn = useRef(false)

  const unlock = useCallback(async () => {
    if (asking.current) return
    asking.current = true
    try {
      const result = await authenticateAsync({
        promptMessage: 'Desbloquear o Fin4n',
        cancelLabel: 'Cancelar',
        disableDeviceFallback: false,
      })
      if (result.success) {
        markActivity()
        setPhase('open')
      }
    } catch {
      // Continua bloqueado; o botão tenta de novo.
    } finally {
      asking.current = false
    }
  }, [])

  const consider = useCallback(
    async (moment: 'opened' | 'returned') => {
      const skip =
        moment === 'opened'
          ? sawSignIn.current
          : !isPast(lastActivity(), Date.now(), lockAfterMs(readLockAfter(prefs.get(LOCK_PREF))))
      // Não deu para conferir a trava do aparelho: bloqueia. Quem não consegue abrir, sai da conta.
      const level = await (skip
        ? Promise.resolve(SecurityLevel.NONE)
        : getEnrolledLevelAsync().catch(() => SecurityLevel.SECRET))
      if (level === SecurityLevel.NONE) {
        if (moment === 'opened') setPhase('open')
        return
      }
      setPhase('locked')
      await unlock()
    },
    [unlock],
  )

  useEffect(() => {
    if (session === null) return
    if (signedIn) queueMicrotask(() => void consider('opened'))
    else sawSignIn.current = true
    // Só na troca de quem está dentro: cada renovação da sessão não pede a digital.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session === null, signedIn, consider])

  useEffect(() => {
    if (!signedIn) return
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void consider('returned')
      else if (state === 'background') {
        markActivity()
        saveActivity()
      }
    })
    return () => {
      listener.remove()
    }
  }, [signedIn, consider])

  const covered = signedIn && phase !== 'open'
  return (
    <View
      style={styles.fill}
      onStartShouldSetResponderCapture={() => {
        markActivity()
        return false
      }}
    >
      <View
        style={styles.fill}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}
      >
        {children}
      </View>
      {covered && <Cover ready={phase === 'locked'} onUnlock={() => void unlock()} />}
    </View>
  )
}

function Cover({ ready, onUnlock }: { ready: boolean; onUnlock: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, styles.cover, { paddingBottom: insets.bottom + 24 }]}
    >
      <View style={styles.center}>
        <Wordmark height={44} />
        {ready && (
          <>
            <Fingerprint size={40} color={color.sub} strokeWidth={1.6} />
            <Txt tone="sub" align="center">
              O Fin4n está bloqueado.
            </Txt>
          </>
        )}
      </View>
      {ready && (
        <View style={styles.actions}>
          <Button title="Desbloquear" onPress={onUnlock} />
          <LeaveAccount />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.bg },
  cover: { backgroundColor: color.bg, paddingHorizontal: space.gutter + 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  actions: { gap: 4 },
})
