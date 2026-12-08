import { useEffect, useRef } from 'react'

/** 30 minutos sem uso. O limite de sessão do Supabase é do plano Pro (ADR 0011). */
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const

/**
 * Chama onIdle depois de `timeoutMs` sem interação. Também confere ao voltar
 * para a aba (o timer do navegador dorme com a aba em segundo plano).
 */
export function useIdleLogout(
  enabled: boolean,
  onIdle: () => void,
  timeoutMs = IDLE_TIMEOUT_MS,
): void {
  const onIdleRef = useRef(onIdle)
  useEffect(() => {
    onIdleRef.current = onIdle
  }, [onIdle])

  useEffect(() => {
    if (!enabled) return
    let lastActivity = Date.now()
    let timer = window.setTimeout(check, timeoutMs)

    function check() {
      const idleFor = Date.now() - lastActivity
      if (idleFor >= timeoutMs) {
        onIdleRef.current()
        return
      }
      timer = window.setTimeout(check, timeoutMs - idleFor)
    }

    function markActivity() {
      lastActivity = Date.now()
    }

    function onVisibility() {
      if (document.visibilityState === 'visible') check()
    }

    for (const event of ACTIVITY_EVENTS)
      window.addEventListener(event, markActivity, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearTimeout(timer)
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, markActivity)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, timeoutMs])
}
