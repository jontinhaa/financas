/** "De onde vem essa conta": cada parcela com nome e sinal, e o total que ela dá. */
import { formatBRL, formatSignedBRL } from '@financas/app-data/lib/format.ts'
import type { Cents } from '@financas/core'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { space } from '../theme/tokens.ts'
import { Group } from './blocks.tsx'
import { Txt } from './Txt.tsx'

export type SheetLine = readonly [name: string, cents: Cents]

export function LinesSheet({
  lines,
  total,
  children,
}: {
  /** A primeira é de onde se parte; as outras somam ou tiram. */
  lines: readonly SheetLine[]
  total: SheetLine
  children?: ReactNode
}) {
  return (
    <View style={styles.sheet}>
      <Group inset={16} onGlass>
        {lines.map(([name, cents], i) => (
          <View key={name} style={styles.line} accessible>
            <Txt tone="sub" style={styles.flex}>
              {name}
            </Txt>
            <Txt tabular>{i === 0 ? formatBRL(cents) : formatSignedBRL(cents)}</Txt>
          </View>
        ))}
        <View style={styles.line} accessible>
          <Txt as="bodyMedium" style={styles.flex}>
            {total[0]}
          </Txt>
          <Txt as="bodyMedium" tabular>
            {formatBRL(Math.abs(total[1]))}
          </Txt>
        </View>
      </Group>
      {children !== undefined && (
        <Txt as="subhead" tone="sub">
          {children}
        </Txt>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  sheet: { gap: 16 },
  flex: { flex: 1 },
  line: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
})
