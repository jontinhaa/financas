/** O saldo dos próximos dias. Arrastar o dedo mostra o dia e o que mexe nele. */
import type { TrailDay } from '@financas/core'
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { useSpoken } from '../../lib/privacy.ts'
import { chart, color, motion } from '../../theme/tokens.ts'
import { haptic } from '../../ui/haptics.ts'
import { Txt } from '../../ui/Txt.tsx'
import { trailGeometry } from './trailGeometry.ts'

const AnimatedPath = Animated.createAnimatedComponent(Path)
const HEIGHT = 132
/** A mesma margem do texto do cartão. */
const SIDE = 18
const TAG = 84

export function TrailChart({
  trail,
  lowestOn,
  label,
  tag,
  onSelect,
}: {
  trail: readonly TrailDay[]
  lowestOn: string
  label: string
  /** A data do ponto mais baixo, escrita ao lado dele. */
  tag?: string
  /** Posição do dia escolhido; null quando solta. */
  onSelect: (index: number | null) => void
}) {
  const spoken = useSpoken()
  const [width, setWidth] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const geometry = useMemo(
    () => (width === 0 ? null : trailGeometry(trail, width, HEIGHT, SIDE)),
    [trail, width],
  )
  const reduced = useReducedMotion()
  const drawn = useSharedValue(reduced ? 1 : 0)
  const ready = geometry !== null
  useEffect(() => {
    if (!ready || reduced) return
    drawn.set(withTiming(1, { duration: motion.draw, easing: Easing.bezier(0.22, 1, 0.36, 1) }))
  }, [drawn, ready, reduced])
  const length = geometry?.length ?? 1
  const line = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - drawn.get()) }))
  const area = useAnimatedProps(() => ({ opacity: Math.max(0, drawn.get() * 2 - 1) }))

  const step = geometry?.step ?? 1
  const count = trail.length
  const choose = (index: number | null) => {
    if (index === selected) return
    if (index !== null) haptic.tick()
    setSelected(index)
    onSelect(index)
  }
  const pan = usePanGesture({
    activeOffsetX: [-6, 6],
    failOffsetY: [-12, 12],
    onUpdate: (event) => {
      'worklet'
      const index = Math.round((event.x - SIDE) / step)
      scheduleOnRN(choose, Math.max(0, Math.min(count - 1, index)))
    },
    onFinalize: () => {
      'worklet'
      scheduleOnRN(choose, null)
    },
  })

  const lowest = trail.findIndex((d) => d.on === lowestOn)
  const short = (trail[lowest]?.cents ?? 0) < 0
  const tint = short ? color.expense : chart[0]
  const point = geometry?.points[selected ?? lowest]
  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={spoken(label)}
        style={styles.chart}
        onLayout={(event) => {
          setWidth(event.nativeEvent.layout.width)
        }}
      >
        {geometry !== null && (
          <Svg width={width} height={HEIGHT}>
            <Defs>
              <LinearGradient id="saldo" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={tint} stopOpacity={0.28} />
                <Stop offset="1" stopColor={tint} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <AnimatedPath d={geometry.area} fill="url(#saldo)" animatedProps={area} />
            {geometry.zeroY !== null && (
              <Line
                x1={SIDE}
                x2={width - SIDE}
                y1={geometry.zeroY}
                y2={geometry.zeroY}
                stroke={color.trace}
                strokeWidth={1.5}
                strokeDasharray={[2, 6]}
                strokeLinecap="round"
              />
            )}
            <AnimatedPath
              d={geometry.line}
              fill="none"
              stroke={tint}
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={[length, length + 20]}
              animatedProps={line}
            />
            {point !== undefined && selected !== null && (
              <Line
                x1={point.x}
                x2={point.x}
                y1={0}
                y2={HEIGHT}
                stroke={color.trace}
                strokeWidth={1.5}
              />
            )}
            {point !== undefined && (
              <Circle
                cx={point.x}
                cy={point.y}
                r={6}
                fill={color.card}
                stroke={tint}
                strokeWidth={4}
              />
            )}
          </Svg>
        )}
        {point !== undefined && selected === null && tag !== undefined && (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.tag,
              {
                left: Math.max(SIDE, Math.min(point.x - TAG / 2, width - SIDE - TAG)),
                // Do lado que sobra: em cima quando o ponto está embaixo, e o contrário.
                top: point.y > HEIGHT / 2 ? point.y - 28 : point.y + 10,
              },
            ]}
          >
            <Txt as="caption" align="center" maxFontSizeMultiplier={1.2}>
              {tag}
            </Txt>
          </View>
        )}
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  chart: { height: HEIGHT },
  tag: { position: 'absolute', width: TAG },
})
