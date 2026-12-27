/**
 * Lançamento gêmeo recém-gravado: mesma conta, valor, data e descrição.
 *
 * Duas janelas, porque são dois casos diferentes:
 * - até 2 minutos é a mesma chamada repetida (a rede perdeu a resposta e o
 *   cliente tentou de novo). O lançamento já existe e não se grava outro, nem
 *   com a confirmação da pessoa;
 * - até 10 minutos é provável repetição sem querer. Grava se a pessoa
 *   confirmar que é outro igual.
 */
import { normalizeText } from '../import/normalize.ts'
import type { Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'

/** Até aqui é a mesma chamada repetida: não grava de novo. */
export const SAME_ENTRY_WINDOW_MS = 2 * 60 * 1000

/** Até aqui é provável repetição: grava só com a confirmação da pessoa. */
export const LIKELY_REPEAT_WINDOW_MS = 10 * 60 * 1000

export interface TwinCandidate {
  accountId: string
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  /** Quando foi gravado (ISO 8601). */
  createdAt: string
}

export type TwinEntry = Omit<TwinCandidate, 'createdAt'>

export type RecentTwin<T> =
  { kind: 'none' } | { kind: 'already_saved'; twin: T } | { kind: 'likely_repeat'; twin: T }

/** O gêmeo mais recente dentro das janelas; data de gravação ilegível não conta. */
export function findRecentTwin<T extends TwinCandidate>(
  candidates: readonly T[],
  entry: TwinEntry,
  now: Date,
): RecentTwin<T> {
  const description = normalizeText(entry.description)
  let best: { twin: T; age: number } | null = null
  for (const candidate of candidates) {
    if (
      candidate.accountId !== entry.accountId ||
      candidate.amountCents !== entry.amountCents ||
      candidate.occurredOn !== entry.occurredOn ||
      normalizeText(candidate.description) !== description
    ) {
      continue
    }
    const created = Date.parse(candidate.createdAt)
    if (Number.isNaN(created)) continue
    // Relógio do banco um pouco à frente: conta como recém-gravado.
    const age = Math.max(0, now.getTime() - created)
    if (age >= LIKELY_REPEAT_WINDOW_MS) continue
    if (best === null || age < best.age) best = { twin: candidate, age }
  }
  if (best === null) return { kind: 'none' }
  return best.age < SAME_ENTRY_WINDOW_MS
    ? { kind: 'already_saved', twin: best.twin }
    : { kind: 'likely_repeat', twin: best.twin }
}
