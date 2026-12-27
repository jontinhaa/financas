import type { Cents, TrailDay } from '@financas/core'

export interface TrailGeometry {
  line: string
  area: string
  /** Altura do zero; null quando o saldo nunca chega perto dele. */
  zeroY: number | null
  points: { x: number; y: number }[]
  step: number
  length: number
}

const TOP = 14
const BOTTOM = 12

/**
 * Saldo em degraus: ele não escorrega de um dia para o outro, muda no dia em
 * que a conta sai. Só posição na tela; os valores vêm do core.
 */
export function trailGeometry(
  trail: readonly TrailDay[],
  width: number,
  height: number,
  side: number,
): TrailGeometry {
  const values = trail.map((d) => d.cents)
  const max = Math.max(0, ...values)
  const low = Math.min(...values, max)
  // O zero entra no desenho quando importa: abaixo dele, ou com o saldo caindo a menos de um terço.
  const showZero = low < max / 3
  const min: Cents = showZero ? Math.min(0, low) : low - (max - low) * 0.25
  const span = Math.max(1, max - min)
  const step = (width - side * 2) / Math.max(1, trail.length - 1)
  const y = (cents: Cents) => TOP + ((max - cents) / span) * (height - TOP - BOTTOM)
  const points = trail.map((d, i) => ({ x: side + i * step, y: y(d.cents) }))
  let line = ''
  let length = 0
  points.forEach((p, i) => {
    const before = points[i - 1]
    if (before === undefined) line = `M${p.x.toFixed(1)} ${p.y.toFixed(1)}`
    else {
      line += `H${p.x.toFixed(1)}`
      if (p.y !== before.y) line += `V${p.y.toFixed(1)}`
      length += p.x - before.x + Math.abs(p.y - before.y)
    }
  })
  const first = points[0]
  const last = points.at(-1)
  return {
    line,
    area:
      first === undefined || last === undefined
        ? ''
        : `${line}V${String(height)}H${first.x.toFixed(1)}Z`,
    zeroY: showZero ? y(0) : null,
    points,
    step,
    length: Math.max(1, length),
  }
}
