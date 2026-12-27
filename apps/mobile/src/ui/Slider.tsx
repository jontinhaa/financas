/** Controle deslizante próprio: acompanha o dedo na thread da interface e avisa a cada passo. */
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { useSpoken } from '../lib/privacy.ts'
import { color, motion, space } from '../theme/tokens.ts'
import { haptic } from './haptics.ts'

const KNOB = 28

export function Slider({
  value,
  max,
  step,
  onChange,
  label,
  valueText,
}: {
  value: number
  max: number
  step: number
  onChange: (value: number) => void
  label: string
  valueText: string
}) {
  const spoken = useSpoken()
  const [width, setWidth] = useState(0)
  const travel = Math.max(1, width - KNOB)
  const x = useSharedValue(0)
  const start = useSharedValue(0)
  const held = useSharedValue(0)
  const top = Math.max(step, max)

  useEffect(() => {
    if (held.get() === 0) x.set(withSpring((Math.min(value, top) / top) * travel, motion.spring))
  }, [value, top, travel, x, held])

  const choose = (raw: number) => {
    const next = Math.max(0, Math.min(top, Math.round(raw / step) * step))
    if (next === value) return
    haptic.tick()
    onChange(next)
  }
  const pan = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet'
      held.set(1)
      start.set(x.get())
    },
    onUpdate: (event) => {
      'worklet'
      const at = Math.max(0, Math.min(travel, start.get() + event.translationX))
      x.set(at)
      scheduleOnRN(choose, (at / travel) * top)
    },
    onFinalize: () => {
      'worklet'
      held.set(0)
    },
  })
  const tap = useTapGesture({
    onActivate: (event) => {
      'worklet'
      scheduleOnRN(choose, ((event.x - KNOB / 2) / travel) * top)
    },
  })
  const gesture = useExclusiveGestures(pan, tap)
  const knob = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { scale: withSpring(held.get() === 1 ? 1.14 : 1, motion.press) },
    ],
  }))
  const filled = useAnimatedStyle(() => ({ width: x.get() + KNOB / 2 }))

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.area}
        onLayout={(event) => {
          setWidth(event.nativeEvent.layout.width)
        }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: spoken(valueText) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          const by = event.nativeEvent.actionName === 'increment' ? step * 5 : -step * 5
          choose(value + by)
        }}
      >
        <View style={styles.track} />
        <Animated.View style={[styles.track, styles.filled, filled]} />
        <Animated.View style={[styles.knob, knob]} />
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  area: { height: space.touch, justifyContent: 'center' },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 8,
    borderRadius: 4,
    backgroundColor: color.traceDim,
  },
  filled: { right: undefined, backgroundColor: color.ink },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    backgroundColor: color.ink,
    boxShadow: '0px 2px 8px rgba(0,0,0,0.5)',
  },
})
