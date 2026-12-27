/** Dias em palavras, do jeito que a pessoa fala. Montados e lidos em UTC, como em app-data. */
import { addDays, APP_TIME_ZONE, toLocalDate, type LocalDate } from '@financas/core'

const shortFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/** "1 de jan": a data mesmo quando é hoje. Sem o ponto da abreviação, que parecia fim de frase. */
export const shortDay = (date: LocalDate): string =>
  shortFormat.format(new Date(`${date}T00:00:00Z`)).replace(/\.$/, '')

/** "hoje", "ontem", "amanhã" ou "21 de dez" */
export function relativeDay(date: LocalDate, today: LocalDate): string {
  if (date === today) return 'hoje'
  if (date === addDays(today, -1)) return 'ontem'
  if (date === addDays(today, 1)) return 'amanhã'
  return shortDay(date)
}

/** Dia que tem nome próprio. */
const isNear = (text: string) => ['hoje', 'ontem', 'amanhã'].includes(text)

/** Depois de um verbo: "venceu ontem", "venceu em 21 de dez". */
export function onDay(date: LocalDate, today: LocalDate): string {
  const near = relativeDay(date, today)
  return isNear(near) ? near : `em ${near}`
}

/** Ao lado da data já escrita: "hoje", "amanhã", "em 3 dias", "desde ontem" ou "há 3 dias". */
export function daysAway(date: LocalDate, today: LocalDate): string {
  const count = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
  if (count === 0) return 'hoje'
  if (count === 1) return 'amanhã'
  if (count === -1) return 'desde ontem'
  return count > 0 ? `em ${String(count)} dias` : `há ${String(-count)} dias`
}

const clockFormat = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: APP_TIME_ZONE,
})

/** "hoje às 10:15", "8 de dez às 10:15" ou, de outro ano, "8 de dez de 2025". Na hora de Belém. */
export function momentText(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const day = toLocalDate(at)
  const today = toLocalDate(now)
  const near = relativeDay(day, today)
  return isNear(near) || day.slice(0, 4) === today.slice(0, 4)
    ? `${near} às ${clockFormat.format(at)}`
    : `${near} de ${day.slice(0, 4)}`
}

/** Depois de um verbo: "conectado hoje às 10:15", "conectado em 8 de dez às 10:15". */
export function onMoment(iso: string, now = new Date()): string {
  const text = momentText(iso, now)
  return isNear(text.split(' ')[0] ?? '') ? text : `em ${text}`
}

const weekdayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' })
const dayMonthFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})

/** "25 de dezembro de 2026", para data que vale como nome, como a versão da política. */
export const fullDate = (date: LocalDate): string =>
  `${dayMonthFormat.format(new Date(`${date}T00:00:00Z`))} de ${date.slice(0, 4)}`

/** "Hoje, 24 de dezembro", "Ontem, 23 de dezembro" ou "Segunda, 21 de dezembro". */
export function dayLabel(date: LocalDate, today: LocalDate): string {
  const at = new Date(`${date}T00:00:00Z`)
  const near = relativeDay(date, today)
  const name = isNear(near) ? near : weekdayFormat.format(at).replace('-feira', '')
  return `${name.charAt(0).toLocaleUpperCase('pt-BR')}${name.slice(1)}, ${dayMonthFormat.format(at)}`
}

/** Cabeçalho de dia na lista; o que ainda não chegou é dito. */
export function dayTitle(date: LocalDate, today: LocalDate): string {
  const near = relativeDay(date, today)
  const title = isNear(near)
    ? near.charAt(0).toLocaleUpperCase('pt-BR') + near.slice(1)
    : date.slice(0, 4) === today.slice(0, 4)
      ? dayLabel(date, today)
      : `${dayLabel(date, today)} de ${date.slice(0, 4)}`
  return date > today ? `${title} · marcado` : title
}
