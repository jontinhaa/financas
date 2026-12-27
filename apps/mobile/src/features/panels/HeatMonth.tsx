/** O mês em quadros: quanto mais claro, mais saiu naquele dia. Tocar num dia abre o valor. */
import { formatBRL, formatDay } from '@financas/app-data/lib/format.ts'
import { weekdayOf, type HeatCalendar, type LocalDate } from '@financas/core'
import { Pressable, StyleSheet, View } from 'react-native'

import { useSpoken } from '../../lib/privacy.ts'
import { color } from '../../theme/tokens.ts'
import { haptic } from '../../ui/haptics.ts'
import { Txt } from '../../ui/Txt.tsx'

/** Do sem gasto ao mais pesado, no azul do aplicativo. */
const HEAT = ['#1f1f23', '#17385c', '#1f5a97', '#338ced', '#a9d2ff'] as const
const LETTERS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'] as const

export function HeatMonth({
  data,
  selected,
  onSelect,
}: {
  data: HeatCalendar
  selected: LocalDate | null
  onSelect: (date: LocalDate) => void
}) {
  const spoken = useSpoken()
  const first = data.days[0]
  if (first === undefined) return null
  const blanks = (weekdayOf(first.date) + 6) % 7
  const cells: (HeatCalendar['days'][number] | null)[] = [
    ...Array.from({ length: blanks }, () => null),
    ...data.days,
  ]
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
  return (
    <View style={styles.grid}>
      <View style={styles.week} importantForAccessibility="no-hide-descendants">
        {LETTERS.map((letter, i) => (
          <Txt key={String(i)} as="caption" tone="sub" align="center" style={styles.cell}>
            {letter}
          </Txt>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={String(w)} style={styles.week}>
          {week.map((day, d) =>
            day === null ? (
              <View key={String(d)} style={styles.cell} />
            ) : (
              <Pressable
                key={day.date}
                accessibilityRole="button"
                accessibilityState={{ selected: day.date === selected }}
                accessibilityLabel={spoken(
                  `${formatDay(day.date)}: ${day.cents > 0 ? formatBRL(day.cents) : 'sem gasto'}`,
                )}
                onPress={() => {
                  haptic.tick()
                  onSelect(day.date)
                }}
                style={[
                  styles.cell,
                  styles.day,
                  { backgroundColor: HEAT[day.level] },
                  day.date === selected && styles.selected,
                ]}
              >
                <Txt
                  as="footnote"
                  tabular
                  maxFontSizeMultiplier={1.15}
                  style={{
                    color: day.level === 4 ? '#000000' : day.level === 0 ? color.sub : color.ink,
                  }}
                >
                  {Number(day.date.slice(8, 10))}
                </Txt>
              </Pressable>
            ),
          )}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  grid: { gap: 5, marginTop: 14 },
  week: { flexDirection: 'row', gap: 5 },
  cell: { flex: 1 },
  day: {
    height: 42,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  selected: { borderColor: color.ink },
})
