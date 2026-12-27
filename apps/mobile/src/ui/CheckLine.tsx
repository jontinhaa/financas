import { StyleSheet, View } from 'react-native'

import { color, space } from '../theme/tokens.ts'
import { Check } from './icons.ts'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'

/** Caixa de marcar com a frase do lado; a linha inteira é o toque. */
export function CheckLine({
  text,
  checked,
  onChange,
}: {
  text: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Press
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={styles.line}
      scaleTo={0.99}
      onPress={() => {
        onChange(!checked)
      }}
    >
      <View style={[styles.box, checked && styles.on]}>
        {checked && <Check size={16} color={color.onInk} strokeWidth={3.4} />}
      </View>
      <Txt style={styles.text}>{text}</Txt>
    </Press>
  )
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: space.touch },
  box: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: color.trace,
    alignItems: 'center',
    justifyContent: 'center',
  },
  on: { backgroundColor: color.ink, borderColor: color.ink },
  text: { flex: 1 },
})
