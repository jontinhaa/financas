/**
 * Ciclo da fatura do cartão (ADR 0015): em que fatura cai cada compra.
 *
 * Datas civis de Belém (ADR 0005). A fatura não é guardada no banco: sai
 * daqui, a partir do dia de fechamento e do dia de vencimento.
 *
 * - O mês da fatura é o mês do vencimento ("fatura de março vence 10/03").
 * - O período vai do fechamento anterior (inclusive) até o fechamento dela
 *   (exclusive): compra no dia do fechamento vai para a fatura seguinte.
 * - Dia 29, 30 ou 31 vira o último dia nos meses mais curtos.
 */
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { isLocalDate, type LocalDate } from '../time.ts'

export interface CardCycle {
  /** Dia do fechamento, de 1 a 31. */
  closingDay: number
  /** Dia do vencimento, de 1 a 31, diferente do fechamento. */
  dueDay: number
}

export interface StatementPeriod {
  /** Mês do vencimento ("AAAA-MM"): é o nome da fatura. */
  month: YearMonth
  /** Primeiro dia do período (o fechamento anterior). */
  opensOn: LocalDate
  /** Dia do fechamento: compra a partir dele já é da fatura seguinte. */
  closesOn: LocalDate
  dueOn: LocalDate
}

export function isCardDay(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 31
}

export function isCardCycle(cycle: CardCycle): boolean {
  return isCardDay(cycle.closingDay) && isCardDay(cycle.dueDay) && cycle.closingDay !== cycle.dueDay
}

function assertCycle(cycle: CardCycle): void {
  if (!isCardCycle(cycle)) {
    throw new RangeError(
      `ciclo inválido: fechamento ${String(cycle.closingDay)}, vencimento ${String(cycle.dueDay)}`,
    )
  }
}

/** Último dia do mês ("2027-02" → 28). */
export function lastDayOf(month: YearMonth): number {
  const [year = 0, m = 1] = month.split('-').map(Number)
  return new Date(Date.UTC(year, m, 0)).getUTCDate()
}

/** O dia `day` do mês, ou o último dia se o mês for mais curto. */
export function dayIn(month: YearMonth, day: number): LocalDate {
  const clamped = Math.min(day, lastDayOf(month))
  return `${month}-${String(clamped).padStart(2, '0')}`
}

/**
 * Mesmo dia `months` meses depois, ou o último dia do mês quando ele for mais
 * curto: 31/01 + 1 = 28/02 (ou 29/02); 31/01 + 2 = 31/03.
 */
export function addMonthsClamped(date: LocalDate, months: number): LocalDate {
  if (!isLocalDate(date)) throw new RangeError(`data inválida: ${String(date)}`)
  return dayIn(shiftMonth(monthOf(date), months), Number(date.slice(8, 10)))
}

/** Vencimento no mesmo mês do fechamento quando o dia dele vem depois. */
function dueMonthOf(closingMonth: YearMonth, cycle: CardCycle): YearMonth {
  return cycle.dueDay > cycle.closingDay ? closingMonth : shiftMonth(closingMonth, 1)
}

function periodOfClosingMonth(closingMonth: YearMonth, cycle: CardCycle): StatementPeriod {
  const month = dueMonthOf(closingMonth, cycle)
  return {
    month,
    opensOn: dayIn(shiftMonth(closingMonth, -1), cycle.closingDay),
    closesOn: dayIn(closingMonth, cycle.closingDay),
    dueOn: dayIn(month, cycle.dueDay),
  }
}

/** Período, fechamento e vencimento da fatura do mês `month` (mês do vencimento). */
export function statementPeriod(month: YearMonth, cycle: CardCycle): StatementPeriod {
  assertCycle(cycle)
  const closingMonth = cycle.dueDay > cycle.closingDay ? month : shiftMonth(month, -1)
  return periodOfClosingMonth(closingMonth, cycle)
}

/** Fatura em que cai uma compra feita em `date`. */
export function statementOf(date: LocalDate, cycle: CardCycle): StatementPeriod {
  assertCycle(cycle)
  const month = monthOf(date)
  const closesOn = dayIn(month, cycle.closingDay)
  return periodOfClosingMonth(date < closesOn ? month : shiftMonth(month, 1), cycle)
}
