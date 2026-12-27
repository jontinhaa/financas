import type { TrailPoint, YearMonth } from '@financas/core'

export interface PlanGeometry {
  free: string
  needed: string
  length: number
  cross: { x: number; y: number } | null
}

const SIDE = 10
const TOP = 14
const BOTTOM = 14

/** Só posição na tela; os valores vêm do core. */
export function planGeometry(
  trail: readonly TrailPoint[],
  month: YearMonth | null,
  width: number,
  height: number,
): PlanGeometry | null {
  if (trail.length < 2) return null
  const values = trail.flatMap((p) => [p.freeCents, p.neededCents])
  const max = Math.max(...values)
  // Um respiro embaixo da linha mais baixa. Partindo do zero, um terço do quadro ficava vazio.
  const low = Math.min(...values)
  const min = low - (max - low) * 0.12
  const span = Math.max(1, max - min)
  const step = (width - SIDE * 2) / (trail.length - 1)
  const x = (i: number) => SIDE + i * step
  const y = (cents: number) => TOP + ((max - cents) / span) * (height - TOP - BOTTOM)
  const path = (pick: (p: TrailPoint) => number) =>
    trail
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(pick(p)).toFixed(1)}`)
      .join('')
  let length = 0
  for (let i = 1; i < trail.length; i++) {
    const [a, b] = [trail[i - 1], trail[i]]
    if (a !== undefined && b !== undefined)
      length += Math.hypot(step, y(b.freeCents) - y(a.freeCents))
  }
  const at = month === null ? -1 : trail.findIndex((p) => p.month === month)
  const point = trail[at]
  return {
    free: path((p) => p.freeCents),
    needed: path((p) => p.neededCents),
    length: Math.max(1, length),
    cross: point === undefined ? null : { x: x(at), y: y(point.freeCents) },
  }
}
