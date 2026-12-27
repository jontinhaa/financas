import { sumCents, type Cents, type LocalDate } from '@financas/core'

export interface DayGroup<T> {
  date: LocalDate
  /** Entradas menos saídas do dia, sem o que só andou entre contas da pessoa. */
  totalCents: Cents
  rows: T[]
}

/** Junta por dia, do mais novo ao mais antigo, na ordem em que vieram dentro do dia. */
export function groupByDay<
  T extends { occurredOn: LocalDate; amountCents: Cents; transferId: string | null },
>(rows: readonly T[]): DayGroup<T>[] {
  const days = new Map<LocalDate, T[]>()
  for (const row of rows) {
    const list = days.get(row.occurredOn)
    if (list === undefined) days.set(row.occurredOn, [row])
    else list.push(row)
  }
  return [...days]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, list]) => ({
      date,
      rows: list,
      totalCents: sumCents(list.filter((r) => r.transferId === null).map((r) => r.amountCents)),
    }))
}
