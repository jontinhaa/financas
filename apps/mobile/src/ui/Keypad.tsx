/**
 * Teclado de valor: os centavos entram pela direita, como na maquininha, então
 * não existe vírgula para errar. O número grande responde a cada tecla.
 */
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { MAX_AMOUNT_CENTS, type Cents } from '@financas/core'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { FadeOut, ZoomIn } from 'react-native-reanimated'

import { color, motion, type } from '../theme/tokens.ts'
import { haptic } from './haptics.ts'
import { Backspace } from './icons.ts'
import { moneyParts } from './Money.tsx'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'apagar'] as const
type Key = (typeof KEYS)[number]

/** O valor depois da tecla. Passou do limite: fica como estava. */
export function pressKey(cents: Cents, key: Key): Cents {
  if (key === 'apagar') return Math.floor(cents / 10)
  const next = key === '00' ? cents * 100 : cents * 10 + Number(key)
  return next > MAX_AMOUNT_CENTS ? cents : next
}

export function Keypad({ cents, onChange }: { cents: Cents; onChange: (cents: Cents) => void }) {
  const { height } = useWindowDimensions()
  const keyHeight = height < 720 ? 48 : 54
  const press = (key: Key) => {
    const next = pressKey(cents, key)
    if (next === cents) {
      if (key !== 'apagar' && cents > 0) haptic.reject()
      return
    }
    haptic.tick()
    onChange(next)
  }
  return (
    <View style={styles.pad}>
      {KEYS.map((key) => (
        <Press
          key={key}
          scaleTo={0.9}
          style={[styles.key, { height: keyHeight }]}
          accessibilityLabel={key === 'apagar' ? 'Apagar' : key}
          onPress={() => {
            press(key)
          }}
          {...(key === 'apagar' && {
            onLongPress: () => {
              haptic.tap()
              onChange(0)
            },
          })}
        >
          {key === 'apagar' ? (
            <Backspace size={24} color={color.ink} />
          ) : (
            <Txt as="title" tabular style={styles.digit} maxFontSizeMultiplier={1.2}>
              {key}
            </Txt>
          )}
        </Press>
      ))}
    </View>
  )
}

/**
 * Cada algarismo é uma peça e o novo chega crescendo. Os outros vão direto para o lugar:
 * animados, dois toques seguidos deixavam o número com vãos ("32 ,5 0").
 */
export function AmountDisplay({ cents, tone = 'ink' }: { cents: Cents; tone?: 'ink' | 'income' }) {
  const parts = moneyParts(cents)
  const text = `${parts.whole}${parts.cents}`
  const size = text.length > 12 ? 34 : text.length > 9 ? 44 : 56
  const ink = cents === 0 ? color.faint : color[tone]
  let digit = 0
  const total = String(cents).length
  const digits = text.replace(/\D/g, '').length
  return (
    <View
      style={styles.amount}
      accessible
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Valor: ${formatBRL(cents)}`}
    >
      <Txt as="title" tone="sub" style={{ marginRight: 6 }}>
        R$
      </Txt>
      {Array.from(text).map((char, i) => {
        const isDigit = /\d/.test(char)
        if (isDigit) digit += 1
        // Conta pela ordem em que foi digitado: o algarismo anda, não troca.
        const typed = digit - (digits - total)
        const id = isDigit
          ? typed > 0
            ? `n${String(typed)}`
            : `z${String(i)}`
          : `${char}${String(text.length - i)}`
        return (
          <Animated.Text
            key={id}
            entering={ZoomIn.duration(motion.quick)}
            exiting={FadeOut.duration(80)}
            allowFontScaling={false}
            style={[
              type.hero,
              styles.char,
              {
                fontSize: size,
                lineHeight: size * 1.16,
                color: isDigit && typed <= 0 ? color.faint : ink,
              },
            ]}
          >
            {char}
          </Animated.Text>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { flexDirection: 'row', flexWrap: 'wrap' },
  key: { width: '33.333%', alignItems: 'center', justifyContent: 'center' },
  digit: { fontSize: 26, lineHeight: 32, fontWeight: 600 },
  amount: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
  },
  char: { letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
})
