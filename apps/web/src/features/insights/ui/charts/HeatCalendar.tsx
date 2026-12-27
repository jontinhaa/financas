import { weekdayOf, type HeatCalendar as HeatData } from '@financas/core'

import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { formatShortMonth } from '../panelView.ts'

const HEAT = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)']
const ROWS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

/**
 * Calendário de calor em SVG próprio, sem dependência (ADR 0036): uma coluna
 * por semana, uma linha por dia (segunda em cima), um azul só do apagado ao
 * forte. Só desenho (aria-hidden); a frase do cartão diz o dia mais pesado.
 * Período longo rola para os lados, com a semana de hoje à vista.
 */
export function HeatCalendar({ data }: { data: HeatData }) {
  const first = data.days[0]
  if (first === undefined) return null
  const offset = (weekdayOf(first.date) + 6) % 7
  const weeks = Math.ceil((offset + data.days.length) / 7)
  const cell = weeks <= 6 ? 28 : weeks <= 14 ? 20 : 14
  const gap = 3
  const left = 28
  const top = 16
  const width = left + weeks * (cell + gap)
  const height = top + 7 * (cell + gap)

  const monthMarks: { x: number; label: string }[] = []
  let lastMonth = ''
  data.days.forEach((day, i) => {
    const month = day.date.slice(0, 7)
    if (month === lastMonth) return
    lastMonth = month
    const col = Math.floor((offset + i) / 7)
    const x = left + col * (cell + gap)
    const previous = monthMarks.at(-1)
    if (previous === undefined || x - previous.x >= 28) {
      monthMarks.push({ x, label: formatShortMonth(month) })
    }
  })

  return (
    <div className="flex flex-col gap-3">
      <div
        tabIndex={0}
        role="group"
        aria-label="Calendário de gastos por dia; role para os lados para ver as semanas antes"
        className="overflow-x-auto rounded-lg pb-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        ref={(el) => {
          // A semana de hoje fica à vista: rola até o fim na primeira vez.
          if (el !== null && el.dataset.scrolled === undefined) {
            el.scrollLeft = el.scrollWidth
            el.dataset.scrolled = ''
          }
        }}
      >
        <svg
          aria-hidden
          width={width}
          height={height}
          viewBox={`0 0 ${String(width)} ${String(height)}`}
          className="block"
        >
          {monthMarks.map((m) => (
            <text key={m.x} x={m.x} y={10} fontSize={10} fill="var(--muted-foreground)">
              {m.label}
            </text>
          ))}
          {ROWS.map((label, row) =>
            row % 2 === 0 ? (
              <text
                key={label}
                x={0}
                y={top + row * (cell + gap) + cell * 0.7}
                fontSize={10}
                fill="var(--muted-foreground)"
              >
                {label}
              </text>
            ) : null,
          )}
          {data.days.map((day, i) => {
            const index = offset + i
            const col = Math.floor(index / 7)
            const row = index % 7
            return (
              <rect
                key={day.date}
                x={left + col * (cell + gap)}
                y={top + row * (cell + gap)}
                width={cell}
                height={cell}
                rx={Math.min(4, cell / 4)}
                fill={HEAT[day.level]}
              >
                <title>
                  {`${formatShortDay(day.date)}: ${day.cents > 0 ? formatBRL(day.cents) : 'sem gasto'}`}
                </title>
              </rect>
            )
          })}
        </svg>
      </div>
      <div aria-hidden className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>Menos</span>
        {HEAT.map((color) => (
          <span key={color} className="size-3 rounded-[3px]" style={{ background: color }} />
        ))}
        <span>Mais</span>
      </div>
    </div>
  )
}
