/** Um passo numerado: o número num círculo, e o que fazer do lado, com o botão dele embaixo. */
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { color } from '../theme/tokens.ts'
import { Txt } from './Txt.tsx'

export function Step({
  number,
  text,
  children,
}: {
  number: number
  text: string
  children?: ReactNode
}) {
  return (
    <View style={styles.step}>
      <View style={styles.number} importantForAccessibility="no-hide-descendants">
        <Txt as="subheadMedium" tabular maxFontSizeMultiplier={1.15}>
          {number}
        </Txt>
      </View>
      <View style={styles.body}>
        <Txt accessibilityLabel={`Passo ${String(number)}. ${text}`}>{text}</Txt>
        {children}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 12 },
  number: {
    width: 28,
    height: 28,
    borderRadius: 14,
    // Alinha o círculo com a primeira linha do texto.
    marginTop: -2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.fill,
  },
  body: { flex: 1, gap: 12 },
})
