import type { Cents, PacePoint } from '@financas/core'

interface Point {
  x: number
  y: number
}

export interface PaceGeometry {
  line: string
  area: string
  average: string
  projection: string
  /** Comprimento da linha, para desenhá-la aos poucos. */
  length: number
  /** Um por dia que já passou. */
  points: Point[]
  /** Distância entre dois dias. */
  step: number
}

/** A ponta redonda da linha encosta na margem do texto: 16 + metade do traço. */
export const SIDE = 18.5
const TOP = 12
const BOTTOM = 8

const path = (points: readonly Point[]) =>
  points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')

/** Só posição na tela: os valores já vêm prontos do core. */
export function paceGeometry(
  pace: readonly PacePoint[],
  projected: readonly { day: number; cents: Cents }[],
  width: number,
  height: number,
): PaceGeometry {
  const values = [
    ...pace.flatMap((p) => [p.currentCents ?? 0, p.averageCents ?? 0]),
    ...projected.map((p) => p.cents),
  ]
  const max = Math.max(1, ...values)
  const step = (width - SIDE * 2) / Math.max(1, pace.length - 1)
  const at = (day: number, cents: Cents): Point => ({
    x: SIDE + (day - 1) * step,
    y: height - BOTTOM - (cents / max) * (height - TOP - BOTTOM),
  })
  const points = pace.flatMap((p) => (p.currentCents === null ? [] : [at(p.day, p.currentCents)]))
  const line = path(points)
  const first = points[0]
  const last = points.at(-1)
  let length = 1
  points.forEach((p, i) => {
    const before = points[i - 1]
    if (before !== undefined) length += Math.hypot(p.x - before.x, p.y - before.y)
  })
  return {
    line,
    area:
      first === undefined || last === undefined
        ? ''
        : `${line}L${last.x.toFixed(1)} ${String(height)}L${first.x.toFixed(1)} ${String(height)}Z`,
    average: path(
      pace.flatMap((p) => (p.averageCents === null ? [] : [at(p.day, p.averageCents)])),
    ),
    projection: path(projected.map((p) => at(p.day, p.cents))),
    length,
    points,
    step,
  }
}
