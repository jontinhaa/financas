/**
 * Datas no fuso fixo do app (ADR 0005).
 *
 * Lançamento, fechamento e vencimento de fatura usam a data civil de
 * America/Belem. Uma compra às 23h em Belém é do mesmo dia, mesmo que em UTC
 * já seja o dia seguinte. Só usa Intl, sem biblioteca de datas.
 */

export const APP_TIME_ZONE = 'America/Belem'

/** Data civil no formato ISO "AAAA-MM-DD". */
export type LocalDate = string

const ISO_LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

const belemDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Converte um instante para a data civil em Belém ("AAAA-MM-DD"). */
export function toLocalDate(instant: Date): LocalDate {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError('data inválida')
  }
  const parts = belemDateFormat.formatToParts(instant)
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/**
 * Confere se o texto é uma data civil ISO existente (rejeita 2026-02-30).
 * Anos abaixo de 1000 são recusados: além de não fazerem sentido aqui,
 * Date.UTC trata os anos 0 a 99 como 1900 a 1999.
 */
export function isLocalDate(value: string): value is LocalDate {
  const match = ISO_LOCAL_DATE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1000 || month < 1 || month > 12 || day < 1) return false
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return day <= lastDay
}

/** Soma (ou subtrai) dias a uma data civil, sem fuso no meio: "2026-12-30" + 3 = "2027-01-02". */
export function addDays(date: LocalDate, days: number): LocalDate {
  if (!isLocalDate(date)) throw new RangeError(`data inválida: ${String(date)}`)
  if (!Number.isSafeInteger(days)) throw new RangeError(`dias inválidos: ${String(days)}`)
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/**
 * O instante de uma hora cheia de um dia em Belém. O Pará não usa horário
 * de verão: a diferença para o UTC é sempre de três horas.
 */
export function instantAt(date: LocalDate, hour: number): Date {
  if (!isLocalDate(date)) throw new RangeError(`data inválida: ${String(date)}`)
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError(`hora inválida: ${String(hour)}`)
  }
  return new Date(Date.parse(`${date}T00:00:00Z`) + (hour + 3) * 3_600_000)
}
