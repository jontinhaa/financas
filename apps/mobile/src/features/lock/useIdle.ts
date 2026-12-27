import { getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'

import { lastActivity, markActivity } from './activity.ts'
import { isPast, SIGN_OUT_AFTER_MS } from './idle.ts'

/**
 * Saída por inatividade só em aparelho sem trava nenhuma. Com digital ou senha
 * da tela, o app bloqueia em vez de sair (LockGate): pedir senha e código a
 * cada meia hora no celular faria a pessoa desligar a proteção.
 */
export function useIdle(enabled: boolean, onIdle: () => void): void {
  const callback = useRef(onIdle)
  useEffect(() => {
    callback.current = onIdle
  }, [onIdle])

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    const check = async () => {
      if (!isPast(lastActivity(), Date.now(), SIGN_OUT_AFTER_MS)) return
      const level = await getEnrolledLevelAsync().catch(() => SecurityLevel.NONE)
      if (!stopped && level === SecurityLevel.NONE) callback.current()
    }
    // Acabou de entrar: o tempo começa a contar agora.
    if (lastActivity() === 0) markActivity()
    void check()
    const timer = setInterval(() => void check(), 60_000)
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check()
    })
    return () => {
      stopped = true
      clearInterval(timer)
      listener.remove()
    }
  }, [enabled])
}
