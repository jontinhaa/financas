/** Linha inteira que liga e desliga, com o interruptor no fim. */
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { haptic } from './haptics.ts'
import { Press } from './Press.tsx'
import { Toggle } from './Toggle.tsx'
import { Txt } from './Txt.tsx'

export function SwitchRow({
  title,
  detail,
  value,
  onChange,
  leading,
  disabled = false,
  inset = false,
  label = title,
}: {
  title: string
  detail?: string
  value: boolean
  onChange: (value: boolean) => void
  leading?: ReactNode
  disabled?: boolean
  /** Dentro de uma lista, com a margem das outras linhas. */
  inset?: boolean
  /** O que o leitor de tela fala, quando o título se repete na tela. */
  label?: string
}) {
  return (
    <Press
      scaleTo={1}
      style={[styles.row, inset && styles.inset]}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      {...(detail !== undefined && { accessibilityHint: detail })}
      onPress={() => {
        haptic.tick()
        onChange(!value)
      }}
    >
      {leading}
      <View style={styles.text}>
        <Txt as="bodyMedium">{title}</Txt>
        {detail !== undefined && (
          <Txt as="footnote" tone="sub">
            {detail}
          </Txt>
        )}
      </View>
      <Toggle on={value} />
    </Press>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  inset: { paddingHorizontal: 16, paddingVertical: 10 },
  text: { flex: 1, gap: 1 },
})
