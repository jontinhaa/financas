/**
 * Mês de referência dos lançamentos ("AAAA-MM"), sempre no calendário de
 * America/Belem (ADR 0005). Uma compra às 23h do dia 31 em Belém é do mês que
 * termina, mesmo que em UTC já seja o mês seguinte.
 */
import { isLocalDate, toLocalDate, type LocalDate } from '../time.ts'
import { MIN_TRANSACTION_DATE } from './transaction.ts'

/** Mês no formato "AAAA-MM". */
export type YearMonth = string

const YEAR_MONTH = /^(\d{4})-(\d{2})$/

/** Mesma faixa de anos de isLocalDate: 1000 a 9999. */
export function isYearMonth(value: string): value is YearMonth {
  const match = YEAR_MONTH.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  return year >= 1000 && month >= 1 && month <= 12
}

/** Mês de uma data civil: "2026-12-31" → "2026-12". */
export function monthOf(date: LocalDate): YearMonth {
  if (!isLocalDate(date)) throw new RangeError(`data inválida: ${String(date)}`)
  return date.slice(0, 7)
}

/** Mês corrente em Belém. */
export function currentMonth(now: Date): YearMonth {
  return monthOf(toLocalDate(now))
}

function toIndex(month: YearMonth): number {
  if (!isYearMonth(month)) throw new RangeError(`mês inválido: ${String(month)}`)
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
}

function fromIndex(index: number): YearMonth {
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const result = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
  if (!isYearMonth(result)) throw new RangeError('mês fora da faixa')
  return result
}

/** Anda `delta` meses para frente (ou para trás, se negativo). */
export function shiftMonth(month: YearMonth, delta: number): YearMonth {
  if (!Number.isSafeInteger(delta)) throw new RangeError(`deslocamento inválido: ${String(delta)}`)
  return fromIndex(toIndex(month) + delta)
}

/** Primeiro mês com lançamento possível: o do piso de datas do banco (2000-01). */
export const FIRST_LEDGER_MONTH: YearMonth = MIN_TRANSACTION_DATE.slice(0, 7)

/**
 * Último mês navegável: o seguinte (9999-12) não teria "mês seguinte" para
 * fechar a faixa de datas (monthRange).
 */
export const LAST_LEDGER_MONTH: YearMonth = '9999-11'

/**
 * Mês que a tela de lançamentos aceita na URL: válido e dentro da faixa em que
 * andar um mês para trás ou para frente nunca sai do calendário.
 */
export function isLedgerMonth(value: string): value is YearMonth {
  return isYearMonth(value) && value >= FIRST_LEDGER_MONTH && value <= LAST_LEDGER_MONTH
}

/**
 * Faixa de datas do mês, meio aberta: `first <= data < nextFirst`.
 * Meio aberta para não depender de quantos dias o mês tem.
 */
export function monthRange(month: YearMonth): { first: LocalDate; nextFirst: LocalDate } {
  return { first: `${month}-01`, nextFirst: `${shiftMonth(month, 1)}-01` }
}
