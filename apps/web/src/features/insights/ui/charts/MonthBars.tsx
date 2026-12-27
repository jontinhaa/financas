import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { formatBRL } from '@financas/app-data/lib/format.ts'

export interface MonthBar {
  key: string
  label: string
  /** Nome completo, para a dica ao passar o mouse. */
  title: string
  cents: number
  highlight?: boolean
}

/** Eixo curto: "R$ 1,2 mil" cabe no celular. Só exibição. */
const compact = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
})

/**
 * Colunas por mês (ou por dia da semana), uma série só: cinza do gráfico, e a
 * coluna em destaque na cor 1. Só desenho (aria-hidden); a frase do cartão diz
 * os números. Ponta de cima arredondada, ancorada na base. Sob demanda.
 */
export default function MonthBars({ bars }: { bars: readonly MonthBar[] }) {
  return (
    <div aria-hidden className="h-40 w-full text-xs md:h-48">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={bars.map((b) => ({
            ...b,
            fill: b.highlight === true ? 'var(--chart-1)' : 'var(--chart-other)',
          }))}
          margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
        >
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            tick={{ fill: 'var(--muted-foreground)' }}
            interval="preserveStartEnd"
            minTickGap={8}
          />
          <YAxis
            width={64}
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'var(--muted-foreground)' }}
            tickFormatter={(value: number) => compact.format(value / 100)}
          />
          <Tooltip
            cursor={{ fill: 'var(--muted)' }}
            formatter={(value) => [typeof value === 'number' ? formatBRL(value) : '', 'Valor']}
            labelFormatter={(_label, payload) => {
              const first = payload[0]?.payload as MonthBar | undefined
              return first?.title ?? ''
            }}
            contentStyle={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              color: 'var(--card-foreground)',
            }}
            itemStyle={{ color: 'var(--card-foreground)' }}
          />
          <Bar dataKey="cents" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
