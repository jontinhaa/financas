/**
 * Quando cada vigia fala e quais lançamentos ele precisa ler (ADR 0017).
 *
 * O servidor roda todos os vigias a cada 15 minutos. Os vigias de lançamento
 * (duplicata, fora do padrão, teto) olham tudo a cada rodada; os agendados
 * (tendência e fechamento) só falam no dia e depois da hora da regra. Repetir
 * a rodada não repete o aviso: a chave de cada um é a mesma.
 */
import { monthOf, monthRange, shiftMonth } from '../ledger/month.ts'
import { addDays, APP_TIME_ZONE, isLocalDate, type LocalDate } from '../time.ts'
import { HISTORY_MONTHS } from '../dashboard/history.ts'
import type { LocalClock } from './types.ts'

/** Até quantos dias depois do dia marcado um vigia agendado ainda fala (rodada perdida). */
export const CATCH_UP_DAYS = 2

/** Quantos dias para trás os vigias de lançamento olham. */
export const RECENT_DAYS = 7

const belemClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** Data e hora ("HH:MM") de Belém num instante. */
export function localClock(instant: Date): LocalClock {
  if (Number.isNaN(instant.getTime())) throw new RangeError('data inválida')
  const parts = belemClock.formatToParts(instant)
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  }
}

/** "08:00:00" ou "08:00" → "08:00". Hora fora do formato é recusada. */
export function normalizeLocalTime(value: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(value)
  if (match === null) throw new RangeError(`hora inválida: ${value}`)
  return `${match[1] ?? ''}:${match[2] ?? ''}`
}

/**
 * Lançamentos que uma rodada precisa ler: do primeiro mês da média do mês
 * fechado (4 meses antes do mês de hoje) até o fim do mês de hoje, para o
 * teto contar o mês inteiro como o painel conta. Faixa meio aberta.
 */
export function monitorWindow(today: LocalDate): { from: LocalDate; until: LocalDate } {
  if (!isLocalDate(today)) throw new RangeError(`data inválida: ${String(today)}`)
  const month = monthOf(today)
  return {
    from: monthRange(shiftMonth(month, -(HISTORY_MONTHS + 1))).first,
    until: monthRange(month).nextFirst,
  }
}

/** Primeiro dia que os vigias de lançamento olham. */
export function recentFrom(today: LocalDate): LocalDate {
  return addDays(today, -RECENT_DAYS)
}

/**
 * Um vigia agendado para o dia `day` do mês, a partir de `localTime`, fala
 * agora? Vale do dia marcado (depois da hora) até CATCH_UP_DAYS dias depois,
 * para uma rodada perdida não perder o aviso.
 */
export function isScheduledDue(now: LocalClock, day: number, localTime: string): boolean {
  const today = Number(now.date.slice(8, 10))
  if (today < day || today > day + CATCH_UP_DAYS) return false
  return today > day || now.time >= normalizeLocalTime(localTime)
}
