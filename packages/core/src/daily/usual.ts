/**
 * "De sempre": os lançamentos que a pessoa repete, para lançar de novo com um
 * toque. A ordem considera quantas vezes, há quanto tempo e se combina com o
 * dia da semana e a hora de agora.
 */
import { normalizeText } from '../import/normalize.ts'
import type { Cents } from '../money.ts'
import { addDays, APP_TIME_ZONE, toLocalDate, type LocalDate } from '../time.ts'

export const USUAL_LOOKBACK_DAYS = 90
export const USUAL_MIN_TIMES = 3
/** Diferença de hora que ainda é "nesta hora". */
const SAME_HOUR_WINDOW = 2

export interface UsualRow {
  accountId: string
  categoryId: string | null
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  transferId: string | null
  installment: unknown
  source: string
  createdAt: string
}

export interface UsualEntry {
  key: string
  description: string
  accountId: string
  categoryId: string | null
  /** O valor mais comum; com sinal. */
  amountCents: Cents
  times: number
}

const hourFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  hourCycle: 'h23',
  timeZone: APP_TIME_ZONE,
})

const hourOf = (instant: Date) => Number(hourFormat.format(instant))
const weekdayOf = (date: LocalDate) => new Date(`${date}T12:00:00Z`).getUTCDay()

export interface UsualOptions {
  /** Só o que começa com isto (o que a pessoa está digitando); vazio = tudo. */
  startsWith?: string
  minTimes?: number
  lookbackDays?: number
}

export function usualEntries(
  rows: readonly UsualRow[],
  now: Date,
  limit: number,
  {
    startsWith = '',
    minTimes = USUAL_MIN_TIMES,
    lookbackDays = USUAL_LOOKBACK_DAYS,
  }: UsualOptions = {},
): UsualEntry[] {
  const today = toLocalDate(now)
  const from = addDays(today, -lookbackDays)
  const typed = normalizeText(startsWith)
  const groups = new Map<string, UsualRow[]>()
  for (const row of rows) {
    if (row.transferId !== null || row.installment !== null) continue
    if (row.occurredOn < from || row.occurredOn > today) continue
    const name = normalizeText(row.description)
    // Vale o começo de qualquer palavra: "sol" acha "Padaria Sol".
    if (name === '' || !` ${name}`.includes(typed === '' ? '' : ` ${typed}`)) continue
    const key = `${name}|${row.accountId}|${row.amountCents < 0 ? 'gasto' : 'receita'}`
    const list = groups.get(key)
    if (list === undefined) groups.set(key, [row])
    else list.push(row)
  }

  const hour = hourOf(now)
  const weekday = weekdayOf(today)
  const scored: { entry: UsualEntry; score: number }[] = []
  for (const [key, list] of groups) {
    if (list.length < minTimes) continue
    const last = list.reduce((a, b) => (b.createdAt > a.createdAt ? b : a))
    let score = 0
    for (const row of list) {
      // Um mês atrás vale metade de hoje.
      const age = Math.max(0, daysBetween(row.occurredOn, today))
      let weight = 30 / (30 + age)
      if (weekdayOf(row.occurredOn) === weekday) weight *= 1.5
      // Só o que foi lançado à mão tem hora de verdade.
      if (row.source !== 'import' && nearHour(hourOf(new Date(row.createdAt)), hour)) weight *= 2
      score += weight
    }
    scored.push({
      score,
      entry: {
        key,
        description: last.description,
        accountId: last.accountId,
        categoryId: last.categoryId,
        amountCents: commonAmount(list, last.amountCents),
        times: list.length,
      },
    })
  }
  return scored
    .sort((a, b) => b.score - a.score || (a.entry.key < b.entry.key ? -1 : 1))
    .slice(0, limit)
    .map((s) => s.entry)
}

function nearHour(a: number, b: number): boolean {
  const gap = Math.abs(a - b)
  return Math.min(gap, 24 - gap) <= SAME_HOUR_WINDOW
}

/** O valor que mais aparece; empate, o mais recente. */
function commonAmount(rows: readonly UsualRow[], last: Cents): Cents {
  const counts = new Map<Cents, number>()
  for (const row of rows) counts.set(row.amountCents, (counts.get(row.amountCents) ?? 0) + 1)
  const top = Math.max(...counts.values())
  if ((counts.get(last) ?? 0) === top) return last
  return [...counts].find(([, n]) => n === top)?.[0] ?? last
}

function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}
