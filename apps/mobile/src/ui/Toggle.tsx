import { useEffect } from 'react'
import { StyleSheet } from 'react-native'
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'

import { color, motion } from '../theme/tokens.ts'

/** Só o desenho: quem recebe o toque é a linha inteira, com o papel de interruptor. */
export function Toggle({ on }: { on: boolean }) {
  const reduced = useReducedMotion()
  const at = useSharedValue(on ? 1 : 0)
  useEffect(() => {
    at.set(reduced ? Number(on) : withSpring(Number(on), motion.spring))
  }, [on, at, reduced])
  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(at.get(), [0, 1], [color.trace, color.income]),
  }))
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * 20 }] }))
  return (
    <Animated.View style={[styles.track, track]}>
      <Animated.View style={[styles.thumb, thumb]} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  track: { width: 51, height: 31, borderRadius: 16, padding: 2 },
  thumb: { width: 27, height: 27, borderRadius: 14, backgroundColor: '#ffffff' },
})
