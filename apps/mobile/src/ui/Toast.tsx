/**
 * Aviso curto que passa por cima de tudo, com "Desfazer" quando dá para voltar
 * atrás. Um por vez. O que só vale depois do prazo (excluir) roda em `onEnd`,
 * sempre uma vez, a não ser que a pessoa desfaça.
 */
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, AppState, StyleSheet } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { color, glass, motion, space } from '../theme/tokens.ts'
import { CircleCheck, TriangleAlert } from './icons.ts'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'

export interface ToastContent {
  text: string
  tone?: 'done' | 'problem'
  undo?: () => void
  /** O prazo acabou sem "Desfazer". */
  onEnd?: () => void
}

type Show = (toast: ToastContent) => void
const ToastContext = createContext<Show | null>(null)

export function useToast(): Show {
  const value = use(ToastContext)
  if (value === null) throw new Error('useToast fora do ToastProvider')
  return value
}

const SHOW_MS = 4000
const UNDO_MS = 6000

export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<(ToastContent & { id: number }) | null>(null)
  const open = useRef<(ToastContent & { id: number }) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const nextId = useRef(0)

  const finish = useCallback((undone: boolean) => {
    const toast = open.current
    if (toast === null) return
    clearTimeout(timer.current)
    open.current = null
    setCurrent(null)
    if (undone) toast.undo?.()
    else toast.onEnd?.()
  }, [])

  const show = useCallback<Show>(
    (toast) => {
      finish(false)
      nextId.current += 1
      const next = { ...toast, id: nextId.current }
      open.current = next
      setCurrent(next)
      AccessibilityInfo.announceForAccessibility(toast.text)
      timer.current = setTimeout(
        () => {
          finish(false)
        },
        toast.undo === undefined ? SHOW_MS : UNDO_MS,
      )
    },
    [finish],
  )

  // Saiu do app ou da conta com o aviso aberto: o que foi pedido vale.
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'background') finish(false)
    })
    return () => {
      listener.remove()
      finish(false)
    }
  }, [finish])

  return (
    <ToastContext value={show}>
      {children}
      {current !== null && <ToastView key={current.id} toast={current} finish={finish} />}
    </ToastContext>
  )
}

function ToastView({ toast, finish }: { toast: ToastContent; finish: (undone: boolean) => void }) {
  const insets = useSafeAreaInsets()
  const drag = useSharedValue(0)
  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onUpdate: (event) => {
      'worklet'
      drag.set(event.translationY > 0 ? event.translationY : event.translationY * 0.12)
    },
    onDeactivate: (event) => {
      'worklet'
      if (drag.get() > 24 || event.velocityY > 500) scheduleOnRN(finish, false)
      else drag.set(withSpring(0, motion.fling))
    },
  })
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: drag.get() }] }))
  const Icon = toast.tone === 'problem' ? TriangleAlert : CircleCheck
  const { undo } = toast
  return (
    <Animated.View
      pointerEvents="box-none"
      entering={FadeInDown.springify().damping(28).stiffness(260)}
      exiting={FadeOutDown.duration(motion.quick)}
      style={[styles.wrap, { bottom: insets.bottom + 150 }]}
    >
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.toast, moved]} accessibilityLiveRegion="polite">
          <Icon size={20} color={toast.tone === 'problem' ? color.warning : color.income} />
          <Txt as="subheadMedium" numberOfLines={3} style={styles.text}>
            {toast.text}
          </Txt>
          {undo !== undefined && (
            <Press
              feedback
              style={styles.undo}
              onPress={() => {
                finish(true)
              }}
            >
              <Txt as="subheadMedium" tone="link">
                Desfazer
              </Txt>
            </Press>
          )}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: space.gutter, right: space.gutter, alignItems: 'center' },
  toast: {
    minHeight: 52,
    maxWidth: 480,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 8,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: glass.solid,
    boxShadow: glass.shadow,
  },
  text: { flexShrink: 1, paddingVertical: 10, paddingRight: 8 },
  undo: { minHeight: space.touch, justifyContent: 'center', paddingHorizontal: 10 },
})
