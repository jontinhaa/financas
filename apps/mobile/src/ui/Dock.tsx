/**
 * Doca: abas em vidro, a barra do Financin e o botão de lançar. Uma peça só,
 * que encolhe para uma linha quando a pessoa está lendo.
 */
import { TabTrigger } from 'expo-router/ui'
import type { LucideIcon } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native'
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { color, dockShade, dockShadeRise, motion, space } from '../theme/tokens.ts'
import { Face } from './Face.tsx'
import { Glass } from './Glass.tsx'
import { ChartPie, House, List, Plus, Target } from './icons.ts'
import { Press, tapFeedback } from './Press.tsx'
import { DOCK_HEIGHT, useShell } from './shell.tsx'
import { Txt } from './Txt.tsx'

export const TABS = [
  { name: 'index', href: '/', label: 'Início', icon: House },
  { name: 'lancamentos', href: '/lancamentos', label: 'Lançamentos', icon: List },
  { name: 'planos', href: '/planos', label: 'Planos', icon: Target },
  { name: 'paineis', href: '/paineis', label: 'Painéis', icon: ChartPie },
] as const

export type TabName = (typeof TABS)[number]['name']

/** O nome mais comprido fica do tamanho dele; as outras abas dividem o resto por igual. */
const WIDEST: TabName = 'lancamentos'

const BIG = 64
const SMALL = 52
const GAP = 8
const PAD = 4

export function Dock({
  current,
  width,
  onAsk,
  onNew,
}: {
  current: TabName
  width: number
  onAsk: () => void
  onNew: () => void
}) {
  const { collapsed } = useShell()
  const insets = useSafeAreaInsets()
  const [frames, setFrames] = useState<Partial<Record<TabName, { x: number; width: number }>>>({})
  const inner = width - space.gutter * 2
  const tabsWidth = inner - BIG - GAP
  const lift = Math.max(insets.bottom + 6, 14)

  const lensX = useSharedValue(PAD)
  const lensWidth = useSharedValue(70)
  const frame = frames[current]
  useEffect(() => {
    if (frame === undefined) return
    lensX.set(withSpring(frame.x + PAD, motion.spring))
    lensWidth.set(withSpring(frame.width, motion.spring))
  }, [frame, lensX, lensWidth])

  const tabs = useAnimatedStyle(() => ({
    width: interpolate(collapsed.get(), [0, 1], [tabsWidth, SMALL]),
    height: interpolate(collapsed.get(), [0, 1], [BIG, SMALL]),
  }))
  const plus = useAnimatedStyle(() => ({
    width: interpolate(collapsed.get(), [0, 1], [BIG, SMALL]),
    height: interpolate(collapsed.get(), [0, 1], [BIG, SMALL]),
  }))
  const ask = useAnimatedStyle(() => ({
    left: interpolate(collapsed.get(), [0, 1], [0, SMALL + GAP]),
    right: interpolate(collapsed.get(), [0, 1], [0, SMALL + GAP]),
    bottom: interpolate(collapsed.get(), [0, 1], [BIG + GAP, 0]),
  }))
  const shade = useAnimatedStyle(() => ({
    top: interpolate(
      collapsed.get(),
      [0, 1],
      [-dockShadeRise, DOCK_HEIGHT - SMALL - dockShadeRise],
    ),
  }))
  const all = useAnimatedStyle(() => ({
    opacity: interpolate(collapsed.get(), [0, 0.5], [1, 0], 'clamp'),
  }))
  const only = useAnimatedStyle(() => ({
    opacity: interpolate(collapsed.get(), [0.5, 1], [0, 1], 'clamp'),
  }))
  const lens = useAnimatedStyle(() => ({
    left: lensX.get(),
    width: lensWidth.get(),
    opacity: interpolate(collapsed.get(), [0, 0.4], [1, 0], 'clamp'),
  }))

  const Current = TABS.find((t) => t.name === current)?.icon ?? House

  return (
    <View pointerEvents="box-none" style={[styles.dock, { bottom: lift }]}>
      <Animated.View pointerEvents="none" style={[styles.shade, { bottom: -lift }, shade]} />

      <Animated.View style={[styles.ask, ask]}>
        <Glass radius={26} style={styles.fill}>
          <Press
            scaleTo={0.98}
            style={styles.askButton}
            onPress={onAsk}
            accessibilityLabel="Lance ou pergunte ao Financin"
          >
            <Face size={34} />
            <Txt
              as="body"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              maxFontSizeMultiplier={1.1}
              style={styles.askText}
            >
              Lance ou pergunte
            </Txt>
          </Press>
        </Glass>
      </Animated.View>

      <Animated.View style={[styles.tabs, tabs]}>
        <Glass radius={32} style={styles.fill} accessibilityRole="tablist">
          <Animated.View style={[styles.lens, lens]} />
          <Animated.View style={[styles.row, { width: tabsWidth }, all]}>
            {TABS.map((tab) => (
              <View
                key={tab.name}
                style={[styles.slot, tab.name !== WIDEST && styles.even]}
                onLayout={({ nativeEvent: { layout } }) => {
                  setFrames((old) => ({
                    ...old,
                    [tab.name]: { x: layout.x - PAD, width: layout.width },
                  }))
                }}
              >
                <TabTrigger name={tab.name} asChild>
                  <TabButton icon={tab.icon} label={tab.label} />
                </TabTrigger>
              </View>
            ))}
          </Animated.View>
          <Expand icon={Current} style={only} />
        </Glass>
      </Animated.View>

      <Animated.View style={[styles.plus, plus]}>
        <Press
          feedback
          accessibilityLabel="Novo lançamento"
          style={styles.plusButton}
          onPress={onNew}
        >
          <Plus size={28} color={color.onInk} strokeWidth={2.2} />
        </Press>
      </Animated.View>
    </View>
  )
}

/** Recebe do TabTrigger o toque e se está na tela. */
function TabButton({
  icon: Icon,
  label,
  isFocused = false,
  onPress,
  ...props
}: PressableProps & { icon: LucideIcon; label: string; isFocused?: boolean }) {
  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }}
      onPress={(event) => {
        if (!isFocused) tapFeedback()
        onPress?.(event)
      }}
      style={styles.tab}
    >
      <Icon
        size={23}
        color={isFocused ? color.ink : color.tabIdle}
        strokeWidth={isFocused ? 2.3 : 2}
      />
      <Txt
        as="tab"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        maxFontSizeMultiplier={1.3}
        tone={isFocused ? 'ink' : 'tabIdle'}
      >
        {label}
      </Txt>
    </Pressable>
  )
}

/** Doca encolhida: a aba atual vira um botão que traz as outras de volta. */
function Expand({ icon: Icon, style }: { icon: LucideIcon; style: object }) {
  const { collapsed } = useShell()
  const cover = useAnimatedStyle(() => ({ display: collapsed.get() > 0.5 ? 'flex' : 'none' }))
  return (
    <Animated.View style={[styles.expand, style, cover]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mostrar as abas"
        style={styles.expandButton}
        onPress={() => {
          collapsed.set(withSpring(0, motion.spring))
        }}
      >
        <Icon size={23} color={color.ink} strokeWidth={2.3} />
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    left: space.gutter,
    right: space.gutter,
    height: DOCK_HEIGHT,
  },
  shade: {
    position: 'absolute',
    left: -space.gutter,
    right: -space.gutter,
    backgroundImage: dockShade,
    backgroundRepeat: 'no-repeat',
  },
  fill: { flex: 1 },
  ask: { position: 'absolute', height: SMALL },
  askButton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 9 },
  askText: { flex: 1, fontSize: 16, color: color.tabIdle, paddingRight: 10 },
  tabs: { position: 'absolute', left: 0, bottom: 0 },
  row: { flex: 1, flexDirection: 'row', padding: PAD },
  slot: { height: BIG - PAD * 2 },
  even: { flexGrow: 1, flexBasis: 0 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 3 },
  lens: {
    position: 'absolute',
    top: PAD,
    height: BIG - PAD * 2,
    borderRadius: (BIG - PAD * 2) / 2,
    backgroundColor: 'rgba(255,255,255,0.13)',
  },
  expand: { position: 'absolute', inset: 0 },
  expandButton: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  plus: { position: 'absolute', right: 0, bottom: 0 },
  plusButton: {
    flex: 1,
    borderRadius: BIG / 2,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 10px 30px rgba(0,0,0,0.42)',
  },
})
