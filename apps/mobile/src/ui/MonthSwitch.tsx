import { formatMonth } from '@financas/app-data/lib/format.ts'
import { currentMonth, shiftMonth, type YearMonth } from '@financas/core'
import { StyleSheet, View } from 'react-native'

import { color, space } from '../theme/tokens.ts'
import { ChevronLeft, ChevronRight } from './icons.ts'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'

/** Troca de mês. Não passa do mês de hoje, a não ser que `future` deixe ver o próximo. */
export function MonthSwitch({
  month,
  onChange,
  future = false,
  short = false,
}: {
  month: YearMonth
  onChange: (month: YearMonth) => void
  future?: boolean
  /** "Dez 2026", para caber com letra grande. */
  short?: boolean
}) {
  const now = currentMonth(new Date())
  const last = future ? shiftMonth(now, 1) : now
  const atEnd = month >= last
  const label = formatMonth(month)
  return (
    <View style={styles.row}>
      <Press
        style={styles.arrow}
        accessibilityLabel="Mês anterior"
        onPress={() => {
          onChange(shiftMonth(month, -1))
        }}
      >
        <ChevronLeft size={22} color={color.ink} />
      </Press>
      <Txt
        as="headline"
        align="center"
        style={styles.label}
        accessibilityLiveRegion="polite"
        accessibilityLabel={label}
      >
        {short
          ? `${label.charAt(0).toLocaleUpperCase('pt-BR')}${label.slice(1, 3)} ${label.slice(-4)}`
          : label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1)}
      </Txt>
      <Press
        style={styles.arrow}
        disabled={atEnd}
        accessibilityLabel="Próximo mês"
        accessibilityState={{ disabled: atEnd }}
        onPress={() => {
          onChange(shiftMonth(month, 1))
        }}
      >
        <ChevronRight size={22} color={atEnd ? color.traceDim : color.ink} />
      </Press>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: space.gutter,
    borderRadius: 24,
    backgroundColor: color.card,
  },
  arrow: { width: 52, height: space.touch, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1 },
})
