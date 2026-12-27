/** Rosca das categorias: cada fatia é um traço redondo. A escolhida acende e as outras apagam. */
import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, G } from 'react-native-svg'

import { motion } from '../../theme/tokens.ts'
import type { ReactNode } from 'react'
import { ringSlices } from './ringGeometry.ts'

const AnimatedCircle = Animated.createAnimatedComponent(Circle)
const SIZE = 216
const STROKE = 20
const R = (SIZE - STROKE) / 2
const LENGTH = 2 * Math.PI * R

export function Ring({
  slices,
  selected,
  children,
}: {
  slices: readonly { key: string; cents: number; tint: string }[]
  selected: string | null
  /** O que aparece no meio. */
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  const drawn = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (!reduced) {
      drawn.set(withTiming(1, { duration: motion.draw, easing: Easing.bezier(0.22, 1, 0.36, 1) }))
    }
  }, [drawn, reduced])
  const arcs = ringSlices(
    slices.map((s) => s.cents),
    LENGTH,
    STROKE,
  )
  return (
    <View style={styles.ring}>
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
        <G transform={`rotate(-90 ${String(SIZE / 2)} ${String(SIZE / 2)})`}>
          {slices.map((slice, i) => {
            const arc = arcs[i]
            return arc === undefined || arc.length === 0 ? null : (
              <Arc
                key={slice.key}
                tint={slice.tint}
                length={arc.length}
                start={arc.start}
                drawn={drawn}
                dim={selected !== null && selected !== slice.key}
              />
            )
          })}
        </G>
      </Svg>
      <View style={styles.middle}>{children}</View>
    </View>
  )
}

function Arc({
  tint,
  length,
  start,
  drawn,
  dim,
}: {
  tint: string
  length: number
  start: number
  drawn: ReturnType<typeof useSharedValue<number>>
  dim: boolean
}) {
  const shown = useSharedValue(1)
  useEffect(() => {
    shown.set(withTiming(dim ? 0.25 : 1, { duration: motion.quick }))
  }, [dim, shown])
  const props = useAnimatedProps(() => ({
    strokeDasharray: [Math.max(length * drawn.get(), 0.5), LENGTH],
    opacity: shown.get(),
  }))
  return (
    <AnimatedCircle
      cx={SIZE / 2}
      cy={SIZE / 2}
      r={R}
      fill="none"
      stroke={tint}
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeDashoffset={-start}
      animatedProps={props}
    />
  )
}

const styles = StyleSheet.create({
  ring: { width: SIZE, height: SIZE, alignSelf: 'center' },
  middle: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: STROKE + 14,
  },
})
