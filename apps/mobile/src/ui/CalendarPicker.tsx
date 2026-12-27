/** Calendário do mês para escolher um dia, com atalhos para hoje e ontem. */
import { formatDay, formatMonth } from '@financas/app-data/lib/format.ts'
import { addDays, dayIn, lastDayOf, monthOf, shiftMonth, type LocalDate } from '@financas/core'
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import { color, space } from '../theme/tokens.ts'
import { Chip } from './Chip.tsx'
import { haptic } from './haptics.ts'
import { ChevronLeft, ChevronRight } from './icons.ts'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'

const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

export function CalendarPicker({
  value,
  today,
  onChange,
  min,
}: {
  value: LocalDate | null
  today: LocalDate
  onChange: (date: LocalDate) => void
  min?: LocalDate
}) {
  const [month, setMonth] = useState(() => monthOf(value ?? today))
  const label = formatMonth(month)
  const blanks = new Date(`${month}-01T00:00:00Z`).getUTCDay()
  const days = Array.from({ length: lastDayOf(month) }, (_, i) => dayIn(month, i + 1))
  const choose = (date: LocalDate) => {
    haptic.tick()
    onChange(date)
  }
  return (
    <View style={styles.all}>
      <View style={styles.quick}>
        <Chip
          title="Hoje"
          selected={value === today}
          onPress={() => {
            choose(today)
          }}
        />
        {(min === undefined || min < today) && (
          <Chip
            title="Ontem"
            selected={value === addDays(today, -1)}
            onPress={() => {
              choose(addDays(today, -1))
            }}
          />
        )}
      </View>
      <View style={styles.head}>
        <Press
          style={styles.arrow}
          accessibilityLabel="Mês anterior"
          onPress={() => {
            setMonth(shiftMonth(month, -1))
          }}
        >
          <ChevronLeft size={22} color={color.ink} />
        </Press>
        <Txt as="headline" align="center" style={styles.month} accessibilityLiveRegion="polite">
          {label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1)}
        </Txt>
        <Press
          style={styles.arrow}
          accessibilityLabel="Próximo mês"
          onPress={() => {
            setMonth(shiftMonth(month, 1))
          }}
        >
          <ChevronRight size={22} color={color.ink} />
        </Press>
      </View>
      <View style={styles.grid}>
        {WEEK.map((name, i) => (
          <View key={i} style={styles.weekday} accessibilityElementsHidden>
            <Txt as="caption" tone="sub">
              {name}
            </Txt>
          </View>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <View key={`vazio${String(i)}`} style={styles.cell} />
        ))}
        {days.map((date) => {
          const selected = date === value
          const disabled = min !== undefined && date < min
          return (
            <Pressable
              key={date}
              style={styles.cell}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={formatDay(date)}
              accessibilityState={{ selected, disabled }}
              onPress={() => {
                choose(date)
              }}
            >
              <View style={[styles.day, selected && styles.selected]}>
                <Txt
                  as="bodyMedium"
                  tabular
                  maxFontSizeMultiplier={1.15}
                  style={{
                    color: selected
                      ? color.onInk
                      : disabled
                        ? color.traceDim
                        : date === today
                          ? color.link
                          : color.ink,
                  }}
                >
                  {Number(date.slice(8))}
                </Txt>
              </View>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  all: { gap: 10 },
  quick: { flexDirection: 'row', gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center' },
  arrow: { width: 52, height: space.touch, alignItems: 'center', justifyContent: 'center' },
  month: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.28%', height: 28, alignItems: 'center', justifyContent: 'center' },
  cell: { width: '14.28%', height: space.touch, alignItems: 'center', justifyContent: 'center' },
  day: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: color.ink },
})
