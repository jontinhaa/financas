import type { LocalDate } from '@financas/core'

/**
 * Agrupa por dia, mantendo a ordem em que os itens chegaram (o banco já
 * devolve do mais recente para o mais antigo).
 */
export function groupByDay<T extends { occurredOn: LocalDate }>(
  items: readonly T[],
): { date: LocalDate; items: T[] }[] {
  const groups: { date: LocalDate; items: T[] }[] = []
  for (const item of items) {
    const last = groups.at(-1)
    if (last?.date === item.occurredOn) last.items.push(item)
    else groups.push({ date: item.occurredOn, items: [item] })
  }
  return groups
}
