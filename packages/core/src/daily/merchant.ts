/** "Nesta loja": o que a pessoa costuma gastar no mesmo lugar deste lançamento. */
import { averageCents } from '../dashboard/flows.ts'
import { sumCents, type Cents } from '../money.ts'
import { seriesKeyOf } from '../recurring/series.ts'
import { addDays, type LocalDate } from '../time.ts'

const WINDOW_DAYS = 30
/** Janelas anteriores que formam o normal. */
const PAST_WINDOWS = 5

export interface MerchantRow {
  id: string
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  bankDescription: string | null
  transferId: string | null
}

export interface MerchantStats {
  /** Compras nos 30 dias que terminam no dia do lançamento, ele incluído. */
  times: number
  /** Soma delas (positiva). */
  cents: Cents
  /** Média das janelas de 30 dias anteriores; null = não havia compra antes. */
  usualCents: Cents | null
  /** Compra anterior a esta. */
  previousOn: LocalDate | null
}

const keyOf = (row: Pick<MerchantRow, 'description' | 'bankDescription'>) =>
  seriesKeyOf(row.bankDescription ?? row.description) ?? seriesKeyOf(row.description)

/** null quando não é gasto, quando o lugar não dá para reconhecer ou na primeira compra. */
export function merchantStats(
  rows: readonly MerchantRow[],
  current: MerchantRow,
): MerchantStats | null {
  if (current.amountCents >= 0 || current.transferId !== null) return null
  const key = keyOf(current)
  if (key === null) return null
  const same = rows.filter(
    (r) =>
      r.amountCents < 0 &&
      r.transferId === null &&
      r.occurredOn <= current.occurredOn &&
      keyOf(r) === key,
  )
  const others = same.filter((r) => r.id !== current.id)
  if (others.length === 0) return null

  const spentIn = (end: LocalDate) => {
    const start = addDays(end, -WINDOW_DAYS)
    const list = same.filter((r) => r.occurredOn > start && r.occurredOn <= end)
    return { times: list.length, cents: -sumCents(list.map((r) => r.amountCents)) }
  }
  const now = spentIn(current.occurredOn)
  const first = same.reduce((min, r) => (r.occurredOn < min ? r.occurredOn : min), '9999-12-31')
  const past: Cents[] = []
  for (let i = 1; i <= PAST_WINDOWS; i++) {
    const end = addDays(current.occurredOn, -WINDOW_DAYS * i)
    if (end < first) break
    past.push(spentIn(end).cents)
  }
  return {
    times: now.times,
    cents: now.cents,
    usualCents: past.length === 0 ? null : averageCents(past),
    previousOn: others.reduce<LocalDate | null>(
      (max, r) => (max === null || r.occurredOn > max ? r.occurredOn : max),
      null,
    ),
  }
}
