import type { LucideIcon } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { ScrollView, StyleSheet } from 'react-native'

import { color, space } from '../theme/tokens.ts'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'

/** Pílula de escolha ou de filtro. Marcada, fica clara e com o texto escuro. */
export function Chip({
  title,
  icon: Icon,
  tint,
  selected = false,
  tight = false,
  onPress,
  label,
}: {
  title: string
  icon?: LucideIcon
  tint?: string
  selected?: boolean
  /** Menos folga dos lados, para mais pílulas caberem numa tela estreita. */
  tight?: boolean
  onPress: () => void
  label?: string
}) {
  const ink = selected ? color.onInk : color.ink
  return (
    <Press
      style={[styles.chip, tight && styles.tight, selected && styles.selected]}
      onPress={onPress}
      accessibilityState={{ selected }}
      {...(label !== undefined && { accessibilityLabel: label })}
    >
      {Icon !== undefined && (
        <Icon size={16} color={selected ? color.onInk : (tint ?? color.sub)} />
      )}
      <Txt as="subheadMedium" numberOfLines={1} style={{ color: ink }}>
        {title}
      </Txt>
    </Press>
  )
}

/** Fileira de pílulas que passa da borda da tela quando não cabe. */
export function ChipRow({ children, tight = false }: { children: ReactNode; tight?: boolean }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.scroll}
      contentContainerStyle={[styles.row, tight && styles.tightRow]}
    >
      {children}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  chip: {
    minHeight: space.touch,
    maxWidth: 240,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
    borderRadius: space.touch / 2,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  tight: { gap: 5, paddingHorizontal: 10 },
  selected: { backgroundColor: color.ink },
  scroll: { flexGrow: 0 },
  row: { gap: 8, paddingHorizontal: space.gutter },
  tightRow: { gap: 6 },
})
