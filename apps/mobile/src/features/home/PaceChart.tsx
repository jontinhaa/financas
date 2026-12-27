/**
 * A linha do mês: o gasto acumulado, a média dos outros meses em pontos e, em
 * cinza, para onde o mês vai. Arrastar o dedo mostra qualquer dia que já passou.
 */
import { projectedPace, type PacePoint } from '@financas/core'
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { useSpoken } from '../../lib/privacy.ts'
import { color, motion } from '../../theme/tokens.ts'
import { tapFeedback } from '../../ui/Press.tsx'
import { paceGeometry, SIDE } from './paceGeometry.ts'

const AnimatedPath = Animated.createAnimatedComponent(Path)
/** Baixo de propósito: embaixo dele têm de caber o livre por dia, o saldo e o que venceu. */
const HEIGHT = 116

export function PaceChart({
  pace,
  label,
  onSelect,
}: {
  pace: readonly PacePoint[]
  /** Resumo em uma frase, para o leitor de tela. */
  label: string
  /** Dia escolhido com o dedo; null quando solta. */
  onSelect: (day: number | null) => void
}) {
  const spoken = useSpoken()
  const [width, setWidth] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const geometry = useMemo(
    () => (width === 0 ? null : paceGeometry(pace, projectedPace(pace), width, HEIGHT)),
    [pace, width],
  )
  const reduced = useReducedMotion()
  const drawn = useSharedValue(reduced ? 1 : 0)
  const ready = geometry !== null
  useEffect(() => {
    if (!ready || reduced) return
    const easing = Easing.bezier(0.22, 1, 0.36, 1)
    drawn.set(withDelay(80, withTiming(1, { duration: motion.draw, easing })))
  }, [drawn, ready, reduced])

  const length = geometry?.length ?? 1
  const line = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - drawn.get()) }))
  const area = useAnimatedProps(() => ({ opacity: Math.max(0, drawn.get() * 2 - 1) }))

  const lastDay = geometry?.points.length ?? 0
  const step = geometry?.step ?? 1
  const choose = (day: number | null) => {
    if (day === selected) return
    if (day !== null) tapFeedback()
    setSelected(day)
    onSelect(day)
  }
  const pan = usePanGesture({
    activeOffsetX: [-6, 6],
    failOffsetY: [-12, 12],
    enabled: lastDay > 0,
    onUpdate: (event) => {
      'worklet'
      const day = Math.round((event.x - SIDE) / step) + 1
      scheduleOnRN(choose, Math.max(1, Math.min(lastDay, day)))
    },
    onFinalize: () => {
      'worklet'
      scheduleOnRN(choose, null)
    },
  })

  const point = geometry?.points[(selected ?? lastDay) - 1]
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
              <LinearGradient id="ritmo" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color.ink} stopOpacity={0.2} />
                <Stop offset="1" stopColor={color.ink} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <AnimatedPath d={geometry.area} fill="url(#ritmo)" animatedProps={area} />
            <Path
              d={geometry.average}
              fill="none"
              stroke={color.faint}
              strokeWidth={2}
              strokeDasharray={[1, 7]}
              strokeLinecap="round"
            />
            <Path
              d={geometry.projection}
              fill="none"
              stroke={color.trace}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <AnimatedPath
              d={geometry.line}
              fill="none"
              stroke={color.ink}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={[length, length + 20]}
              animatedProps={line}
            />
            {/* O fio liga o ponto ao dia dele no eixo; com o dedo, sobe até o topo. */}
            {point !== undefined && (
              <Line
                x1={point.x}
                x2={point.x}
                y1={selected === null ? point.y : 0}
                y2={HEIGHT}
                stroke={selected === null ? color.traceDim : color.trace}
                strokeWidth={1.5}
              />
            )}
            {point !== undefined && (
              <Circle
                cx={point.x}
                cy={point.y}
                r={8}
                fill={color.bg}
                stroke={color.ink}
                strokeWidth={5}
              />
            )}
          </Svg>
        )}
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({ chart: { height: HEIGHT, marginTop: 2 } })
