/** Colunas de poucos valores. O nome fica embaixo; a de destaque é a branca. */
import { StyleSheet, View } from 'react-native'

import { useSpoken } from '../../lib/privacy.ts'
import { color } from '../../theme/tokens.ts'
import { Txt } from '../../ui/Txt.tsx'

export function Columns({
  items,
  label,
}: {
  items: readonly { key: string; name: string; cents: number; strong: boolean }[]
  /** A frase que diz os mesmos números para o leitor de tela. */
  label: string
}) {
  const spoken = useSpoken()
  const max = Math.max(1, ...items.map((i) => i.cents))
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="image"
      accessibilityLabel={spoken(label)}
    >
      {items.map((item) => (
        <View key={item.key} style={styles.column}>
          <View style={styles.track}>
            <View
              style={[
                styles.bar,
                {
                  height: `${String(Math.max(3, (item.cents / max) * 100))}%` as `${number}%`,
                  backgroundColor: item.strong ? color.ink : color.trace,
                },
              ]}
            />
          </View>
          <Txt as="caption" tone={item.strong ? 'ink' : 'sub'} numberOfLines={1}>
            {item.name}
          </Txt>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6, marginTop: 14 },
  column: { flex: 1, alignItems: 'center', gap: 6 },
  track: { height: 96, alignSelf: 'stretch', justifyContent: 'flex-end' },
  bar: { borderRadius: 8, minHeight: 4 },
})
