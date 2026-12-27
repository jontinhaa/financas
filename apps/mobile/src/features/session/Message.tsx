import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { color, space } from '../../theme/tokens.ts'
import { Txt } from '../../ui/Txt.tsx'

/** Tela de um recado só: o que houve e o que fazer. */
export function Message({
  title,
  text,
  children,
}: {
  title: string
  text: string
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  return (
    <View
      style={[styles.screen, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
    >
      <View style={styles.text}>
        <Txt as="largeTitle" accessibilityRole="header">
          {title}
        </Txt>
        <Txt tone="sub">{text}</Txt>
      </View>
      <View style={styles.actions}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.gutter + 4 },
  text: { flex: 1, justifyContent: 'center', gap: 10 },
  actions: { gap: 4 },
})
