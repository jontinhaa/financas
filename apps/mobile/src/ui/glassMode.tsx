import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { AccessibilityInfo, Platform } from 'react-native'

import { prefs } from '../lib/deviceStorage.ts'

/** Android 12: antes disso o desfoque é feito por software e trava a rolagem. */
const ANDROID_WITH_BLUR = 31

export type GlassMode = 'liquid' | 'blur' | 'solid'

export function deviceCanBlur(os: string, version: number | string): boolean {
  return os === 'ios' || (os === 'android' && Number(version) >= ANDROID_WITH_BLUR)
}

interface GlassSettings {
  canBlur: boolean
  /** Escolha da pessoa nos Ajustes. */
  wanted: boolean
  setWanted: (value: boolean) => void
  mode: 'blur' | 'solid'
}

const GlassContext = createContext<GlassSettings | null>(null)

export function GlassProvider({ children }: { children: ReactNode }) {
  const canBlur = deviceCanBlur(Platform.OS, Platform.Version)
  const [wanted, setWantedState] = useState(() => prefs.get('vidro') !== 'solido')
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    if (Platform.OS !== 'ios') return
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setReduced)
    const listener = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduced)
    return () => {
      listener.remove()
    }
  }, [])

  const setWanted = useCallback((value: boolean) => {
    prefs.set('vidro', value ? 'desfoque' : 'solido')
    setWantedState(value)
  }, [])

  const value = useMemo<GlassSettings>(
    () => ({
      canBlur,
      wanted,
      setWanted,
      mode: canBlur && wanted && !reduced ? 'blur' : 'solid',
    }),
    [canBlur, wanted, setWanted, reduced],
  )
  return <GlassContext value={value}>{children}</GlassContext>
}

export function useGlassSettings(): GlassSettings {
  const value = use(GlassContext)
  if (value === null) throw new Error('useGlassSettings fora do GlassProvider')
  return value
}
