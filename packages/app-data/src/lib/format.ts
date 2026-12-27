import {
  APP_TIME_ZONE,
  assertCents,
  isLocalDate,
  isYearMonth,
  type Cents,
  type LocalDate,
  type YearMonth,
} from '@financas/core'

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Formata centavos como "R$ 1.234,56"; negativo com o sinal de menos
 * tipográfico (U+2212), mais legível que o hífen ao lado do R$ e igual em
 * saldos e lançamentos. É o único ponto em que o valor vira fração, e só para
 * exibir (regra 1 do AGENTS.md).
 */
export function formatBRL(value: Cents): string {
  assertCents(value)
  const absolute = brl.format(Math.abs(value) / 100)
  return value < 0 ? `\u2212${absolute}` : absolute
}

/** Valor de lançamento com sinal explícito: "+R$ 10,00" ou "−R$ 10,00". */
export function formatSignedBRL(value: Cents): string {
  return value > 0 ? `+${formatBRL(value)}` : formatBRL(value)
}

/**
 * Centavos para o campo de edição: 123456 → "1234,56", -500 → "-5,00".
 * Só aritmética inteira (resto e divisão exata), sem float.
 */
export function centsToInput(value: Cents): string {
  assertCents(value)
  const absolute = Math.abs(value)
  const cents = absolute % 100
  const reais = (absolute - cents) / 100
  return `${value < 0 ? '-' : ''}${String(reais)},${String(cents).padStart(2, '0')}`
}

// Datas civis são montadas em UTC e formatadas em UTC: o fuso do aparelho
// não consegue empurrar o dia para trás nem para frente.
const dayFormat = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})
const shortDayFormat = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
})
const numericDayFormat = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
})
const monthFormat = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

function civilDate(date: LocalDate): Date {
  if (!isLocalDate(date)) throw new RangeError(`data inválida: ${String(date)}`)
  return new Date(`${date}T00:00:00Z`)
}

/** "segunda-feira, 7 de dezembro" */
export function formatDay(date: LocalDate): string {
  return dayFormat.format(civilDate(date))
}

/** "07 de dez." */
export function formatShortDay(date: LocalDate): string {
  return shortDayFormat.format(civilDate(date))
}

/** "07/12/2026" */
export function formatNumericDay(date: LocalDate): string {
  return numericDayFormat.format(civilDate(date))
}

/** "dezembro de 2026" */
export function formatMonth(month: YearMonth): string {
  if (!isYearMonth(month)) throw new RangeError(`mês inválido: ${String(month)}`)
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`))
}

const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: APP_TIME_ZONE,
})

/** Instante ISO na hora de Belém: "8 de dez., 10:15". */
export function formatDateTime(iso: string): string {
  const instant = new Date(iso)
  if (Number.isNaN(instant.getTime())) throw new RangeError(`instante inválido: ${iso}`)
  return dateTimeFormat.format(instant)
}
