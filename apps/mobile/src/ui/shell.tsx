/**
 * O que as telas das abas e a doca dividem: a posição da rolagem. Rolou para
 * baixo, a doca vira uma linha; rolou para cima ou chegou ao topo, ela volta.
 */
import { useFocusEffect } from 'expo-router'
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { AccessibilityInfo, ScrollView, StyleSheet, View } from 'react-native'
import Animated, {
  interpolate,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { color, topShade, motion, space } from '../theme/tokens.ts'
import { Txt } from './Txt.tsx'
import { useLargeText } from './useLargeText.ts'
import { Wordmark } from './Wordmark.tsx'

export const DOCK_HEIGHT = 124
export const BAR_HEIGHT = 48

interface Shell {
  /** 0 = doca inteira, 1 = uma linha. */
  collapsed: SharedValue<number>
  /** 1 = algo já passa por baixo da barra do topo: entra a sombra. */
  under: SharedValue<number>
  /** 1 = o título grande saiu da tela: entra o pequeno. */
  scrolled: SharedValue<number>
  /** Leitor de tela ligado: a doca não encolhe, para as abas não sumirem do caminho. */
  pinned: SharedValue<boolean>
  /** Letra grande: a doca começa em uma linha e só abre no toque, para sobrar tela. */
  small: SharedValue<boolean>
}

const ShellContext = createContext<Shell | null>(null)

/** O que fica no topo enquanto a pessoa lê o resto da tela: assunto e número. */
interface Compact {
  label: string
  value: string
}

const CompactContext = createContext<Compact | null>(null)
const SetCompactContext = createContext<(value: Compact | null) => void>(() => undefined)

export function ShellProvider({ children }: { children: ReactNode }) {
  const collapsed = useSharedValue(0)
  const under = useSharedValue(0)
  const scrolled = useSharedValue(0)
  const pinned = useSharedValue(false)
  const large = useLargeText()
  const small = useSharedValue(large)
  useEffect(() => {
    small.set(large)
    collapsed.set(large && !pinned.get() ? 1 : 0)
  }, [large, small, collapsed, pinned])
  useEffect(() => {
    const set = (on: boolean) => {
      pinned.set(on)
      if (on) collapsed.set(0)
    }
    void AccessibilityInfo.isScreenReaderEnabled().then(set)
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', set)
    return () => {
      listener.remove()
    }
  }, [pinned, collapsed])
  const value = useMemo(
    () => ({ collapsed, under, scrolled, pinned, small }),
    [collapsed, under, scrolled, pinned, small],
  )
  const [compact, setCompact] = useState<Compact | null>(null)
  return (
    <ShellContext value={value}>
      <SetCompactContext value={setCompact}>
        <CompactContext value={compact}>{children}</CompactContext>
      </SetCompactContext>
    </ShellContext>
  )
}

/** A tela sem título diz o que mostrar no topo depois que o número grande rola para fora. */
export function useCompactTitle(label: string, value: string) {
  const set = use(SetCompactContext)
  useEffect(() => {
    set({ label, value })
    return () => {
      set(null)
    }
  }, [set, label, value])
}

export function useShell(): Shell {
  const value = use(ShellContext)
  if (value === null) throw new Error('useShell fora do ShellProvider')
  return value
}

/** Quanto rola até o título grande sumir: o do Início é o número do mês, mais embaixo. */
const TITLE_GONE = 40
const HERO_GONE = 112

/** Leva a rolagem até um ponto da tela; null fora de uma aba. */
const JumpContext = createContext<((y: number) => void) | null>(null)

/**
 * Um pedaço da tela que alguém pode pedir. Com `asked`, a rolagem para nele assim que a
 * altura dele é conhecida. Precisa ser filho direto do conteúdo da aba.
 */
export function Spot({
  asked,
  onShown,
  children,
}: {
  asked: boolean
  onShown: () => void
  children: ReactNode
}) {
  const jump = use(JumpContext)
  const [y, setY] = useState<number | null>(null)
  useEffect(() => {
    if (!asked || y === null) return
    jump?.(y)
    onShown()
  }, [asked, y, jump, onShown])
  return (
    <View
      onLayout={(event) => {
        setY(event.nativeEvent.layout.y)
      }}
    >
      {children}
    </View>
  )
}

const AnimatedScroll = Animated.createAnimatedComponent(ScrollView)

/** Tela de aba: título grande na linha dos botões do topo, que rola junto com o conteúdo. */
export function TabScreen({ title, children }: { title: string | null; children: ReactNode }) {
  const { collapsed, under, scrolled, pinned, small } = useShell()
  const insets = useSafeAreaInsets()
  const last = useSharedValue(0)
  const scroll = useAnimatedRef<Animated.ScrollView>()
  const top = insets.top + BAR_HEIGHT
  const jump = useCallback(
    (y: number) => {
      scroll.current?.scrollTo({ y: Math.max(0, y - top), animated: true })
    },
    [scroll, top],
  )
  const gone = title === null ? HERO_GONE : TITLE_GONE

  /** Onde esta aba parou: as outras telas mexem na mesma barra, e ao voltar ela se acerta. */
  const place = useSharedValue(0)
  useFocusEffect(
    useCallback(() => {
      under.set(withTiming(place.get() > 8 ? 1 : 0, { duration: motion.quick }))
      scrolled.set(withTiming(place.get() > gone ? 1 : 0, { duration: motion.quick }))
      if (small.get() && !pinned.get()) collapsed.set(withSpring(1, motion.spring))
    }, [under, scrolled, place, gone, small, pinned, collapsed]),
  )

  const onScroll = useAnimatedScrollHandler((event) => {
    const y = event.contentOffset.y
    place.set(y)
    const end = y + event.layoutMeasurement.height > event.contentSize.height - 30
    const delta = y - last.get()
    under.set(withTiming(y > 8 ? 1 : 0, { duration: motion.quick }))
    scrolled.set(withTiming(y > gone ? 1 : 0, { duration: motion.quick }))
    if ((y < 24 || delta < -10) && !small.get()) collapsed.set(withSpring(0, motion.spring))
    else if (delta > 6 && !end && !pinned.get()) collapsed.set(withSpring(1, motion.spring))
    if (Math.abs(delta) > 6) last.set(y)
  })

  return (
    <AnimatedScroll
      ref={scroll}
      onScroll={onScroll}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={{
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + DOCK_HEIGHT + 60,
      }}
    >
      {title === null ? (
        <View style={styles.logo}>
          <Wordmark />
        </View>
      ) : (
        <View style={styles.title}>
          <Txt as="largeTitle" accessibilityRole="header">
            {title}
          </Txt>
        </View>
      )}
      <JumpContext value={jump}>{children}</JumpContext>
    </AnimatedScroll>
  )
}

/** Fechada até a última linha do título pequeno, para nada passar por trás da letra. */
const SHADE_SOLID = 50
const SHADE_END = 88

/** Sombra no topo quando algo passa por baixo dos botões, e o título pequeno. */
export function ScrollEdge({ title }: { title: string | null }) {
  const { under, scrolled } = useShell()
  const compact = use(CompactContext)
  const insets = useSafeAreaInsets()
  const shade = useAnimatedStyle(() => ({ opacity: under.get() }))
  const small = useAnimatedStyle(() => ({
    opacity: scrolled.get(),
    transform: [{ translateY: interpolate(scrolled.get(), [0, 1], [8, 0]) }],
  }))
  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.edge,
          {
            height: insets.top + SHADE_END,
            backgroundImage: topShade(insets.top + SHADE_SOLID, insets.top + SHADE_END),
          },
          shade,
        ]}
      />
      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.small, { top: insets.top + 8 }, small]}
      >
        {title !== null ? (
          <Txt as="title" numberOfLines={1}>
            {title}
          </Txt>
        ) : (
          compact !== null && (
            <>
              <Txt as="caption" tone="sub" maxFontSizeMultiplier={1.15}>
                {compact.label}
              </Txt>
              <Txt as="headline" tabular numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {compact.value}
              </Txt>
            </>
          )
        )}
      </Animated.View>
    </>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: color.bg },
  logo: {
    height: BAR_HEIGHT,
    justifyContent: 'center',
    // O traço do logotipo começa um décimo da altura para dentro do desenho.
    paddingLeft: space.gutter - 3,
    marginBottom: 14,
  },
  title: {
    minHeight: BAR_HEIGHT,
    justifyContent: 'center',
    paddingLeft: space.gutter,
    paddingRight: space.gutter + 112,
    marginBottom: 14,
  },
  edge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundRepeat: 'no-repeat',
  },
  small: {
    position: 'absolute',
    left: space.gutter,
    right: space.gutter + 112,
    height: BAR_HEIGHT,
    justifyContent: 'center',
  },
})
