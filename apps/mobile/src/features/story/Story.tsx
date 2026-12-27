/**
 * Telas cheias que se passam com o dedo: a retrospectiva e "Sua semana".
 * Nada passa sozinho: cada um lê no próprio tempo.
 */
import { useRouter } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { color, mix, motion, space } from '../../theme/tokens.ts'
import { haptic } from '../../ui/haptics.ts'
import { X } from '../../ui/icons.ts'
import { Press } from '../../ui/Press.tsx'
import { Txt } from '../../ui/Txt.tsx'

export interface StoryPage {
  key: string
  /** Cor do brilho de cima. */
  tint: string
  body: ReactNode
}

export function Story({ title, pages }: { title: string; pages: readonly StoryPage[] }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const [at, setAt] = useState(0)
  const index = Math.min(at, pages.length - 1)
  const page = pages[index]
  const drag = useSharedValue(0)

  const leave = () => {
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }
  const go = (step: 1 | -1) => {
    const next = index + step
    if (next < 0) return
    if (next >= pages.length) {
      leave()
      return
    }
    haptic.tick()
    // A tela nova entra do lado para onde a pessoa foi.
    drag.set(step * 46)
    drag.set(withSpring(0, motion.spring))
    setAt(next)
  }

  const pan = usePanGesture({
    activeOffsetX: [-14, 14],
    failOffsetY: [-18, 18],
    onUpdate: (event) => {
      'worklet'
      drag.set(event.translationX * 0.5)
    },
    onDeactivate: (event) => {
      'worklet'
      const far = Math.abs(event.translationX) > 60 || Math.abs(event.velocityX) > 500
      drag.set(withSpring(0, motion.fling))
      if (far) scheduleOnRN(go, event.translationX < 0 ? 1 : -1)
    },
  })
  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: drag.get() }],
    opacity: 1 - Math.min(Math.abs(drag.get()) / 160, 0.6),
  }))

  if (page === undefined) return null
  return (
    <View style={styles.screen}>
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundImage: `linear-gradient(${mix(page.tint, '#000000', 0.42)}, ${mix(page.tint, '#000000', 0.12)} 34%, #000000 68%)`,
          },
        ]}
      />
      <GestureDetector gesture={pan}>
        <View style={styles.fill}>
          <View style={styles.zones}>
            <Pressable
              style={styles.back}
              accessibilityRole="button"
              accessibilityLabel="Tela anterior"
              accessibilityState={{ disabled: index === 0 }}
              onPress={() => {
                go(-1)
              }}
            />
            <Pressable
              style={styles.next}
              accessibilityRole="button"
              accessibilityLabel={index === pages.length - 1 ? 'Fechar' : 'Próxima tela'}
              onPress={() => {
                go(1)
              }}
            />
          </View>
          {/* O toque vale também em cima das letras; botão e lista de dentro continuam com o deles. */}
          <Pressable
            accessible={false}
            focusable={false}
            style={styles.fill}
            onPress={({ nativeEvent }) => {
              go(nativeEvent.pageX < width / 3 ? -1 : 1)
            }}
          >
            <Animated.View
              key={page.key}
              pointerEvents="box-none"
              accessibilityLiveRegion="polite"
              style={[
                styles.body,
                { paddingTop: insets.top + 96, paddingBottom: insets.bottom + 40 },
                moved,
              ]}
            >
              {page.body}
            </Animated.View>
          </Pressable>
        </View>
      </GestureDetector>
      <View pointerEvents="box-none" style={[styles.top, { top: insets.top + 10 }]}>
        <View
          style={styles.marks}
          accessible
          accessibilityLabel={`Tela ${String(index + 1)} de ${String(pages.length)}`}
        >
          {pages.map((p, i) => (
            <Mark key={p.key} on={i <= index} />
          ))}
        </View>
        <View style={styles.head} pointerEvents="box-none">
          <Txt as="headline" style={styles.fill} numberOfLines={1}>
            {title}
          </Txt>
          <Press style={styles.close} accessibilityLabel="Fechar" onPress={leave}>
            <X size={24} color={color.ink} strokeWidth={2.4} />
          </Press>
        </View>
      </View>
    </View>
  )
}

function Mark({ on }: { on: boolean }) {
  const style = useAnimatedStyle(
    () => ({ opacity: withTiming(on ? 1 : 0.28, { duration: motion.quick }) }),
    [on],
  )
  return <Animated.View style={[styles.mark, style]} />
}

/** Frase de abertura, em cima do que importa. */
export function Lead({ children }: { children: ReactNode }) {
  return (
    <Txt as="title" style={styles.soft}>
      {children}
    </Txt>
  )
}
/** Nome ou palavra em destaque. */
export function Word({ children }: { children: ReactNode }) {
  return (
    <Txt as="word" adjustsFontSizeToFit numberOfLines={3} minimumFontScale={0.6}>
      {children}
    </Txt>
  )
}
export function Detail({ children }: { children: ReactNode }) {
  return (
    <Txt as="statement" style={styles.soft}>
      {children}
    </Txt>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  fill: { flex: 1 },
  zones: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  back: { flex: 1 },
  next: { flex: 2 },
  body: { flex: 1, justifyContent: 'center', gap: 14, paddingHorizontal: space.gutter },
  soft: { opacity: 0.86 },
  top: { position: 'absolute', left: 0, right: 0, paddingHorizontal: space.gutter, gap: 4 },
  marks: { flexDirection: 'row', gap: 4 },
  mark: { flex: 1, height: 3, borderRadius: 2, backgroundColor: color.ink },
  head: { flexDirection: 'row', alignItems: 'center' },
  close: {
    width: space.touch,
    height: space.touch,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -10,
  },
})
