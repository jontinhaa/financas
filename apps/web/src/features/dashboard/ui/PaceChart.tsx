import type { PacePoint } from '@financas/core'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { formatBRL } from '@financas/app-data/lib/format.ts'

/** Eixo curto: "R$ 1,2 mil" cabe no celular. Só exibição. */
const compact = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
})

/**
 * Linha de ritmo: gasto acumulado do mês contra o acumulado médio dos meses
 * anteriores. O gráfico é só visual (aria-hidden); o texto ao lado, no painel,
 * diz os mesmos números para quem não enxerga o desenho.
 * Carregado sob demanda (lazy): o Recharts não entra na carga inicial.
 */
export default function PaceChart({ points }: { points: readonly PacePoint[] }) {
  const hasAverage = points.some((p) => p.averageCents !== null)
  return (
    <div aria-hidden className="h-48 w-full text-xs md:h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={[...points]} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            tick={{ fill: 'var(--muted-foreground)' }}
            interval="preserveStartEnd"
            minTickGap={16}
          />
          <YAxis
            width={64}
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'var(--muted-foreground)' }}
            tickFormatter={(value: number) => compact.format(value / 100)}
          />
          <Tooltip
            formatter={(value, name) => [
              typeof value === 'number' ? formatBRL(value) : '',
              name === 'currentCents' ? 'Este mês' : 'Média',
            ]}
            labelFormatter={(day) => (typeof day === 'number' ? `Dia ${String(day)}` : '')}
            contentStyle={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              color: 'var(--card-foreground)',
            }}
          />
          {hasAverage && (
            <Line
              type="monotone"
              dataKey="averageCents"
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          )}
          <Line
            type="monotone"
            dataKey="currentCents"
            stroke="var(--primary)"
            strokeWidth={2.5}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
