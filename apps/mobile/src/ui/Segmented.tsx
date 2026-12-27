/** Escolha entre poucas opções lado a lado; o fundo desliza até a escolhida. */
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated'

import { motion, space } from '../theme/tokens.ts'
import { haptic } from './haptics.ts'
import { Txt } from './Txt.tsx'

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  const [width, setWidth] = useState(0)
  const slot = width === 0 ? 0 : (width - PAD * 2) / options.length
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  const lens = useAnimatedStyle(() => ({
    transform: [{ translateX: withSpring(index * slot, motion.spring) }],
  }))
  return (
    <View
      style={styles.track}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      onLayout={({ nativeEvent }) => {
        setWidth(nativeEvent.layout.width)
      }}
    >
      {slot > 0 && <Animated.View style={[styles.lens, { width: slot }, lens]} />}
      {options.map((option) => (
        <Pressable
          key={option.value}
          style={styles.option}
          accessibilityRole="radio"
          accessibilityState={{ checked: option.value === value }}
          onPress={() => {
            if (option.value === value) return
            haptic.tick()
            onChange(option.value)
          }}
        >
          <Txt
            as="subheadMedium"
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            tone={option.value === value ? 'ink' : 'sub'}
          >
            {option.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  )
}

const PAD = 3

const styles = StyleSheet.create({
  track: {
    height: space.touch,
    flexDirection: 'row',
    padding: PAD,
    borderRadius: space.touch / 2,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  lens: {
    position: 'absolute',
    top: PAD,
    bottom: PAD,
    left: PAD,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
})
