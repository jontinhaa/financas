import { useEffect } from 'react'
import { View, type DimensionValue } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import { color, radius, space } from '../theme/tokens.ts'

export function Skeleton({
  width = '100%',
  height,
  round = 10,
}: {
  width?: DimensionValue
  height: number
  round?: number
}) {
  const reduced = useReducedMotion()
  const beat = useSharedValue(1)
  useEffect(() => {
    if (!reduced) beat.set(withRepeat(withTiming(0.5, { duration: 900 }), -1, true))
  }, [beat, reduced])
  const style = useAnimatedStyle(() => ({ opacity: beat.get() }))
  return (
    <Animated.View
      style={[{ width, height, borderRadius: round, backgroundColor: color.muted }, style]}
    />
  )
}

/** A forma da tela enquanto o dado vem. O leitor de tela ouve só "Carregando". */
export function ScreenSkeleton() {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Carregando"
      style={{ paddingHorizontal: space.gutter, gap: 14 }}
    >
      <Skeleton width={150} height={18} />
      <Skeleton width={240} height={52} />
      <Skeleton width="80%" height={18} />
      <Skeleton height={180} round={radius.card} />
      <Skeleton height={110} round={radius.card} />
      <Skeleton height={190} round={radius.card} />
    </View>
  )
}
