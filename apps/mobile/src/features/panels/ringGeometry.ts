export interface RingSlice {
  /** Comprimento do arco desenhado, já sem o vão. */
  length: number
  /** Onde ele começa, no sentido do relógio a partir do topo. */
  start: number
}

/**
 * Arcos de ponta redonda numa rosca. A ponta passa metade da espessura para
 * cada lado, então o vão desconta isso: sem o desconto, as fatias se cobrem.
 */
export function ringSlices(
  values: readonly number[],
  circumference: number,
  stroke: number,
): RingSlice[] {
  const total = values.reduce((a, b) => a + Math.max(b, 0), 0)
  if (total <= 0) return []
  if (values.filter((v) => v > 0).length === 1) {
    return values.map((v) => ({ length: v > 0 ? circumference : 0, start: 0 }))
  }
  const gap = stroke + 5
  let at = 0
  return values.map((value) => {
    const size = (Math.max(value, 0) / total) * circumference
    // Fatia fina vira um ponto redondo, mas não some.
    const length = value <= 0 ? 0 : Math.max(size - gap, 0.5)
    const slice = { length, start: at + Math.min(gap / 2, size / 2) }
    at += size
    return slice
  })
}
