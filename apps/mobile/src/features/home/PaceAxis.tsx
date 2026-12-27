import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Line } from 'react-native-svg'

import { color, space } from '../../theme/tokens.ts'
import { Txt } from '../../ui/Txt.tsx'
import { SIDE } from './paceGeometry.ts'

/** Largura do quadro do dia, para ficar centrado no ponto. */
const DAY = 48

/**
 * Embaixo da linha do mês: o dia do ponto, no lugar dele, e um pedaço de cada
 * linha ao lado do nome. O gráfico já é lido em uma frase, então o leitor de
 * tela pula esta parte.
 */
export function PaceAxis({
  days,
  day,
  isToday,
  average,
  projection,
}: {
  /** Dias do mês. */
  days: number
  /** Dia do ponto. */
  day: number
  isToday: boolean
  average: boolean
  projection: boolean
}) {
  const [width, setWidth] = useState(0)
  const x = SIDE + ((day - 1) * (width - SIDE * 2)) / Math.max(1, days - 1)
  const left = Math.max(space.gutter, Math.min(width - space.gutter - DAY, x - DAY / 2))
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width)
      }}
    >
      <View style={styles.days}>
        <Txt as="caption" tone="sub" style={{ opacity: day <= 3 ? 0 : 1 }}>
          1º
        </Txt>
        <Txt as="caption" tone="sub" style={{ opacity: day >= days - 3 ? 0 : 1 }}>
          {String(days)}
        </Txt>
        {width > 0 && day > 0 && (
          <Txt as="caption" align="center" numberOfLines={1} style={[styles.day, { left }]}>
            {isToday ? 'hoje' : String(day)}
          </Txt>
        )}
      </View>
      {average && (
        <View style={styles.legend}>
          <Key label="sua média" dotted />
          {projection && <Key label="previsão" />}
        </View>
      )}
    </View>
  )
}

function Key({ label, dotted = false }: { label: string; dotted?: boolean }) {
  return (
    <View style={styles.key}>
      <Svg width={22} height={6}>
        <Line
          x1={3}
          x2={dotted ? 20 : 19}
          y1={3}
          y2={3}
          stroke={dotted ? color.faint : color.trace}
          strokeWidth={dotted ? 2.5 : 5}
          strokeLinecap="round"
          {...(dotted && { strokeDasharray: [0.5, 7.5] })}
        />
      </Svg>
      <Txt as="caption" tone="sub">
        {label}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  days: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space.gutter,
    paddingTop: 4,
  },
  day: { position: 'absolute', top: 4, width: DAY },
  legend: { flexDirection: 'row', gap: 18, paddingHorizontal: space.gutter, paddingTop: 10 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
})
