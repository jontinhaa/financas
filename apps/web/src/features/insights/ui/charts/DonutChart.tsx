import { Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

import { formatBRL } from '@financas/app-data/lib/format.ts'

export interface DonutSlice {
  key: string
  name: string
  cents: number
  color: string
}

/**
 * Rosca das categorias. Só desenho (aria-hidden): a legenda ao lado e a frase
 * do cartão dizem os mesmos números. Fatias separadas por 2 px da cor do
 * cartão, sem animação. Carregado sob demanda: o Recharts não entra na carga
 * inicial.
 */
export default function DonutChart({ slices }: { slices: readonly DonutSlice[] }) {
  return (
    <div aria-hidden className="size-40 shrink-0 md:size-44">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={slices.map((s) => ({ ...s, fill: s.color }))}
            dataKey="cents"
            nameKey="name"
            innerRadius="62%"
            outerRadius="100%"
            stroke="var(--card)"
            strokeWidth={2}
            startAngle={90}
            endAngle={-270}
            isAnimationActive={false}
          />
          <Tooltip
            formatter={(value, name) => [
              typeof value === 'number' ? formatBRL(value) : '',
              String(name),
            ]}
            contentStyle={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              color: 'var(--card-foreground)',
            }}
            itemStyle={{ color: 'var(--card-foreground)' }}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
