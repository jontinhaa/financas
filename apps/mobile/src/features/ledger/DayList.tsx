import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { formatSignedBRL } from '@financas/app-data/lib/format.ts'
import type { LocalDate } from '@financas/core'
import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { LinearTransition } from 'react-native-reanimated'

import { space } from '../../theme/tokens.ts'
import { Group } from '../../ui/blocks.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { groupByDay } from './groupByDay.ts'
import { dayTitle } from './days.ts'
import { TransactionRow } from './TransactionRow.tsx'

const settle = LinearTransition.springify().damping(28).stiffness(260)

/** Lançamentos agrupados por dia. Entrou ou saiu um, os outros dias se ajeitam no lugar. */
export function DayList({
  rows,
  today,
  withTotals = true,
}: {
  rows: readonly Transaction[]
  today: LocalDate
  withTotals?: boolean
}) {
  const days = useMemo(() => groupByDay(rows), [rows])
  return days.map((day) => (
    <Animated.View key={day.date} layout={settle} style={styles.day}>
      <View style={styles.head} accessible accessibilityRole="header">
        <Txt as="headline" style={styles.date}>
          {dayTitle(day.date, today)}
        </Txt>
        {withTotals && day.rows.length > 1 && day.totalCents !== 0 && (
          <Txt as="subhead" tone="sub" tabular>
            {formatSignedBRL(day.totalCents)}
          </Txt>
        )}
      </View>
      <Group>
        {day.rows.map((t) => (
          <TransactionRow key={t.id} transaction={t} />
        ))}
      </Group>
    </Animated.View>
  ))
}

const styles = StyleSheet.create({
  day: { marginTop: 22, paddingHorizontal: space.gutter },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    gap: 12,
  },
  date: { flex: 1 },
})
