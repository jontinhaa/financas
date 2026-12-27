import { StyleSheet, View } from 'react-native'

import { color, radius } from '../../theme/tokens.ts'
import { Txt } from '../../ui/Txt.tsx'

/** O que deu errado no formulário inteiro, em cima dos campos. */
export function FormError({ text }: { text: string | null | undefined }) {
  if (text === null || text === undefined) return null
  return (
    <View style={styles.error}>
      <Txt as="subhead" tone="expenseText" accessibilityLiveRegion="polite">
        {text}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  error: {
    backgroundColor: color.expenseSoft,
    borderRadius: radius.field,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
})
