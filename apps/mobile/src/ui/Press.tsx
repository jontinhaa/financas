import type { ReactNode } from 'react'
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'

import { useSpoken } from '../lib/privacy.ts'
import { motion } from '../theme/tokens.ts'
import { haptic } from './haptics.ts'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/** Toque curto, só em ação que muda algo ou troca de lugar. */
export const tapFeedback = haptic.tap

export type PressProps = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>
  children?: ReactNode
  /** Quanto encolhe ao apertar. 1 = não mexe (linhas de lista usam a cor). */
  scaleTo?: number
  feedback?: boolean
  /** Valor que a pessoa está conferindo agora: o rótulo fica como veio. */
  reveal?: boolean
}

/** Botão do app: responde no toque, pode ser cancelado e nunca espera a animação. */
export function Press({
  scaleTo = 0.96,
  feedback = false,
  onPressIn,
  onPressOut,
  onPress,
  style,
  children,
  reveal = false,
  accessibilityLabel,
  accessibilityHint,
  ...props
}: PressProps) {
  const spoken = useSpoken()
  const say = reveal ? String : spoken
  const pressed = useSharedValue(0)
  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.get() * (1 - scaleTo) }],
  }))
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...props}
      {...(accessibilityLabel !== undefined && { accessibilityLabel: say(accessibilityLabel) })}
      {...(accessibilityHint !== undefined && { accessibilityHint: say(accessibilityHint) })}
      onPressIn={(event) => {
        pressed.set(withSpring(1, motion.press))
        onPressIn?.(event)
      }}
      onPressOut={(event) => {
        pressed.set(withSpring(0, motion.press))
        onPressOut?.(event)
      }}
      onPress={(event) => {
        if (feedback) tapFeedback()
        onPress?.(event)
      }}
      style={[style, animated]}
    >
      {children}
    </AnimatedPressable>
  )
}
