/**
 * Períodos dos painéis e da retrospectiva (plano dos painéis, seção 3.1).
 *
 * Datas civis inclusivas no calendário de America/Belem: "hoje" já chega
 * convertido para Belém (toLocalDate), e daqui para frente só se soma dia.
 */
import { addDays, isLocalDate, type LocalDate } from '../time.ts'

export const PERIOD_PRESETS = ['week', 'month', 'year', 'all', 'custom'] as const
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]

/** Datas inclusivas, no fuso de Belém. */
export interface Period {
  from: LocalDate
  to: LocalDate
}

function assertDate(date: LocalDate, label: string): void {
  if (!isLocalDate(date)) throw new RangeError(`${label} inválida: ${String(date)}`)
}

/** Dias corridos de `from` até `to`, contando os dois (um dia só = 1). */
export function periodDays(period: Period): number {
  assertDate(period.from, 'data inicial')
  assertDate(period.to, 'data final')
  const start = Date.parse(`${period.from}T00:00:00Z`)
  const end = Date.parse(`${period.to}T00:00:00Z`)
  return Math.round((end - start) / 86_400_000) + 1
}

/** 0 = domingo, 1 = segunda … 6 = sábado (como Date.getUTCDay). */
export function weekdayOf(date: LocalDate): number {
  assertDate(date, 'data')
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

/**
 * week = segunda-feira desta semana até hoje; month = dia 1 até hoje;
 * year = 1º de janeiro até hoje; all = primeiro lançamento até hoje (sem
 * lançamento, só hoje); custom = o período dado, que precisa vir em ordem.
 */
export function resolvePeriod(
  preset: PeriodPreset,
  today: LocalDate,
  firstActivity: LocalDate | null,
  custom?: Period,
): Period {
  assertDate(today, 'data de hoje')
  switch (preset) {
    case 'week': {
      const sinceMonday = (weekdayOf(today) + 6) % 7
      return { from: addDays(today, -sinceMonday), to: today }
    }
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today }
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today }
    case 'all': {
      if (firstActivity === null) return { from: today, to: today }
      assertDate(firstActivity, 'data do primeiro lançamento')
      return { from: firstActivity < today ? firstActivity : today, to: today }
    }
    case 'custom': {
      if (custom === undefined) throw new RangeError('período personalizado sem datas')
      if (periodDays(custom) < 1) throw new RangeError('período com a data final antes da inicial')
      return { from: custom.from, to: custom.to }
    }
  }
}

/** O período anterior de mesmo tamanho, terminando na véspera do início. */
export function previousPeriod(period: Period): Period {
  const days = periodDays(period)
  if (days < 1) throw new RangeError('período com a data final antes da inicial')
  const to = addDays(period.from, -1)
  return { from: addDays(to, -(days - 1)), to }
}

/** A data está dentro do período (inclusivo nas duas pontas). */
export function inPeriod(date: LocalDate, period: Period): boolean {
  return date >= period.from && date <= period.to
}
