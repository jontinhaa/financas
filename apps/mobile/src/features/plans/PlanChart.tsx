/** Duas linhas: o dinheiro livre subindo e quanto a compra pede. Onde cruzam é a data. */
import type { LocalDate, TrailPoint, YearMonth } from '@financas/core'
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'

import { useSpoken } from '../../lib/privacy.ts'
import { color, motion, space } from '../../theme/tokens.ts'
import { Txt } from '../../ui/Txt.tsx'
import { planGeometry } from './planGeometry.ts'

const AnimatedPath = Animated.createAnimatedComponent(Path)
const HEIGHT = 128

export function PlanChart({
  trail,
  month,
  today,
  label,
}: {
  trail: readonly TrailPoint[]
  month: YearMonth | null
  today: LocalDate
  label: string
}) {
  const spoken = useSpoken()
  const [width, setWidth] = useState(0)
  const geometry = useMemo(
    () => (width === 0 ? null : planGeometry(trail, month, width, HEIGHT)),
    [trail, month, width],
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
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={spoken(label)}
      onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width)
      }}
    >
      <View style={styles.chart}>
        {geometry !== null && (
          <Svg width={width} height={HEIGHT}>
            <Path
              d={geometry.needed}
              fill="none"
              stroke={color.trace}
              strokeWidth={2.5}
              strokeDasharray={[2, 7]}
              strokeLinecap="round"
            />
            <AnimatedPath
              d={geometry.free}
              fill="none"
              stroke={color.ink}
              strokeWidth={4}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={[length, length + 20]}
              animatedProps={line}
            />
            {geometry.cross !== null && (
              <Circle
                cx={geometry.cross.x}
                cy={geometry.cross.y}
                r={7}
                fill={color.card}
                stroke={color.income}
                strokeWidth={4.5}
              />
            )}
          </Svg>
        )}
      </View>
      <Axis
        trail={trail}
        month={month}
        today={today}
        x={geometry?.cross?.x ?? null}
        width={width}
      />
    </View>
  )
}

const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
/** "mar 2027": cabe embaixo do ponto. */
const shortMonth = (month: YearMonth) =>
  `${monthFormat.format(new Date(`${month}-01T00:00:00Z`)).replace('.', '')} ${month.slice(0, 4)}`

/** Largura do quadro da data, para ficar centrada no ponto. */
const DATE = 84

/** As datas do gráfico: hoje, a do cruzamento e a do fim. O leitor de tela já ouviu a frase. */
function Axis({
  trail,
  month,
  today,
  x,
  width,
}: {
  trail: readonly TrailPoint[]
  month: YearMonth | null
  today: LocalDate
  x: number | null
  width: number
}) {
  const last = trail.at(-1)?.month ?? null
  const near = (edge: number) => x !== null && Math.abs(x - edge) < DATE
  return (
    <View style={styles.axis} importantForAccessibility="no-hide-descendants">
      <Txt as="caption" tone="sub" style={near(0) && styles.gone}>
        hoje
      </Txt>
      <Txt as="caption" tone="sub" style={near(width) && styles.gone}>
        {last === null ? '' : shortMonth(last)}
      </Txt>
      {x !== null && month !== null && (
        <Txt
          as="caption"
          align="center"
          numberOfLines={1}
          style={[
            styles.date,
            { left: Math.max(space.gutter, Math.min(width - space.gutter - DATE, x - DATE / 2)) },
          ]}
        >
          {month === today.slice(0, 7) ? 'hoje' : shortMonth(month)}
        </Txt>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  chart: { height: HEIGHT },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space.gutter,
    paddingTop: 4,
  },
  date: { position: 'absolute', top: 4, width: DATE },
  gone: { opacity: 0 },
})
