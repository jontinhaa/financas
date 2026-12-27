/**
 * Folha inferior em vidro. Vive na mesma árvore da tela, sem o Modal do React
 * Native, porque o desfoque do Android não atravessa outra janela.
 */
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react'
import {
  AccessibilityInfo,
  BackHandler,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  FadeIn,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { color, glass, motion, radius, space } from '../theme/tokens.ts'
import { Glass, GlassRest } from './Glass.tsx'
import { X } from './icons.ts'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'
import { useKeyboard } from './useKeyboard.ts'

interface SheetContent {
  title: string
  body: ReactNode
  /** O corpo cuida da própria rolagem (formulário com teclado de valor). */
  bare?: boolean
}

interface SheetApi {
  open: (content: SheetContent) => void
  close: () => void
  isOpen: boolean
}

const UnsavedContext = createContext<SharedValue<boolean> | null>(null)
const SheetContext = createContext<SheetApi | null>(null)
const ContentContext = createContext<{ content: SheetContent | null; onClosed: () => void } | null>(
  null,
)

export function useSheet(): SheetApi {
  const value = use(SheetContext)
  if (value === null) throw new Error('useSheet fora do SheetProvider')
  return value
}

/**
 * O que o formulário da folha tem preenchido. Mudou desde que abriu: tocar fora, o X,
 * o voltar e arrastar perguntam antes de fechar. `close()` fecha direto, para quem salvou.
 */
export function useUnsaved(value: unknown): void {
  const unsaved = use(UnsavedContext)
  const now = JSON.stringify(value)
  const [first] = useState(now)
  useEffect(() => {
    unsaved?.set(now !== first)
    return () => {
      unsaved?.set(false)
    }
  }, [unsaved, now, first])
}

export function SheetProvider({ children }: { children: ReactNode }) {
  const [content, setContent] = useState<SheetContent | null>(null)
  const [isOpen, setOpen] = useState(false)
  const unsaved = useSharedValue(false)
  const open = useCallback((next: SheetContent) => {
    setContent(next)
    setOpen(true)
  }, [])
  const close = useCallback(() => {
    setOpen(false)
  }, [])
  const onClosed = useCallback(() => {
    setContent(null)
  }, [])
  const api = useMemo(() => ({ open, close, isOpen }), [open, close, isOpen])
  const slot = useMemo(() => ({ content, onClosed }), [content, onClosed])
  return (
    <SheetContext value={api}>
      <UnsavedContext value={unsaved}>
        <ContentContext value={slot}>{children}</ContentContext>
      </UnsavedContext>
    </SheetContext>
  )
}

/** Onde a folha aparece. Fica por último dentro da GlassScene. */
export function SheetLayer() {
  const slot = use(ContentContext)
  const { isOpen, close } = useSheet()
  if (slot?.content == null) return null
  return (
    <SheetView
      key="folha"
      content={slot.content}
      isOpen={isOpen}
      close={close}
      onClosed={slot.onClosed}
    />
  )
}

function SheetView({
  content,
  isOpen,
  close,
  onClosed,
}: {
  content: SheetContent
  isOpen: boolean
  close: () => void
  onClosed: () => void
}) {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  /** 0 = na tela, 1 = fora dela. */
  const away = useSharedValue(1)
  const drag = useSharedValue(0)
  /** A folha sobe com o teclado, e nada fica escondido. */
  const { height: keyboard, offset: lift } = useKeyboard()

  useEffect(() => {
    if (!isOpen) Keyboard.dismiss()
  }, [isOpen])
  const head = useRef<ComponentRef<typeof View>>(null)
  const unsaved = use(UnsavedContext)
  /** Tentou fechar com coisa preenchida: pergunta uma vez. */
  const [asking, setAsking] = useState(false)
  const leave = useCallback(() => {
    if (unsaved?.get() === true) {
      Keyboard.dismiss()
      setAsking(true)
    } else close()
  }, [unsaved, close])

  // O leitor de tela vai para o título da folha, em vez de ficar perdido atrás dela.
  useEffect(() => {
    if (isOpen && head.current !== null)
      AccessibilityInfo.sendAccessibilityEvent(head.current, 'focus')
  }, [isOpen, content.title])

  useEffect(() => {
    if (isOpen) {
      drag.set(0)
      away.set(withSpring(0, motion.sheet))
      return
    }
    away.set(
      withTiming(1, { duration: 240 }, (finished) => {
        if (finished === true) scheduleOnRN(onClosed)
      }),
    )
  }, [isOpen, away, drag, onClosed])

  useEffect(() => {
    if (!isOpen) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      leave()
      return true
    })
    return () => {
      back.remove()
    }
  }, [isOpen, leave])

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onUpdate: (event) => {
      'worklet'
      // Para cima resiste; para baixo acompanha o dedo.
      drag.set(event.translationY > 0 ? event.translationY : event.translationY * 0.12)
    },
    onDeactivate: (event) => {
      'worklet'
      const out = drag.get() > 90 || event.velocityY > 900
      if (out && unsaved?.get() === true) {
        drag.set(withSpring(0, motion.fling))
        scheduleOnRN(leave)
      } else if (out) {
        // Sai na velocidade do dedo.
        drag.set(withSpring(height, { ...motion.fling, velocity: event.velocityY }))
        scheduleOnRN(close)
      } else drag.set(withSpring(0, { ...motion.fling, velocity: event.velocityY }))
    },
  })

  const sheet = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(away.get(), [0, 1], [0, height]) + drag.get() - lift.get() },
    ],
  }))
  const veil = useAnimatedStyle(() => ({
    opacity: interpolate(away.get(), [0, 1], [1, 0], 'clamp'),
  }))

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, styles.veil, veil]}>
        {/* O leitor de tela já tem o X e o voltar do Android. */}
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          style={StyleSheet.absoluteFill}
          onPress={leave}
        />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          {
            bottom: keyboard > 0 ? 8 : Math.max(insets.bottom + 4, 8),
            maxHeight:
              keyboard > 0 ? height - keyboard - insets.top - 24 : height - insets.top - 24,
          },
          sheet,
        ]}
      >
        {/* Com o teclado, a folha fica sólida, como as da Apple quando sobem: cada letra
            digitada não refaz o desfoque da tela inteira. */}
        <GlassRest on={keyboard > 0}>
          <Glass
            radius={radius.sheet}
            tint={glass.sheetTint}
            style={styles.shrink}
            contentStyle={styles.inside}
          >
            <GestureDetector gesture={pan}>
              <View style={styles.head}>
                <View style={styles.grab} />
                <View ref={head} accessible accessibilityRole="header">
                  <Txt as="headline" align="center">
                    {content.title}
                  </Txt>
                </View>
                <Press style={styles.close} accessibilityLabel="Fechar" onPress={leave}>
                  <X size={20} color={color.ink} />
                </Press>
              </View>
            </GestureDetector>
            {asking && (
              <Animated.View entering={FadeIn.duration(motion.quick)} style={styles.ask}>
                <Txt accessibilityLiveRegion="polite">
                  Fechar sem salvar? O que você preencheu se perde.
                </Txt>
                <View style={styles.answers}>
                  <Press
                    style={styles.answer}
                    accessibilityLabel="Continuar aqui"
                    onPress={() => {
                      setAsking(false)
                    }}
                  >
                    <Txt as="bodyMedium">Continuar aqui</Txt>
                  </Press>
                  <Press style={styles.answer} accessibilityLabel="Descartar" onPress={close}>
                    <Txt as="bodyMedium" tone="expenseText">
                      Descartar
                    </Txt>
                  </Press>
                </View>
              </Animated.View>
            )}
            {content.bare === true ? (
              <View style={styles.bare}>{content.body}</View>
            ) : (
              <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.body}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {content.body}
              </ScrollView>
            )}
          </Glass>
        </GlassRest>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  veil: { backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { position: 'absolute', left: 8, right: 8 },
  shrink: { flexShrink: 1 },
  inside: { flex: 0, flexShrink: 1 },
  // O centro do título é o centro do X: 14 + 48 / 2.
  head: { height: 68, justifyContent: 'center', paddingTop: 8 },
  grab: {
    position: 'absolute',
    top: 8,
    alignSelf: 'center',
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#6b6b74',
  },
  close: {
    position: 'absolute',
    right: 12,
    top: 14,
    width: space.touch,
    height: space.touch,
    borderRadius: space.touch / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  ask: { paddingHorizontal: space.gutter, paddingBottom: 12, gap: 10 },
  answers: { flexDirection: 'row', gap: 8 },
  answer: {
    flex: 1,
    minHeight: space.touch,
    borderRadius: space.touch / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  scroll: { flexGrow: 0 },
  body: { paddingHorizontal: space.gutter, paddingTop: 4, paddingBottom: 20 },
  bare: { flexShrink: 1, paddingTop: 4, paddingBottom: 16 },
})
