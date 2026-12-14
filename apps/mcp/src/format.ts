/**
 * Texto que volta para o Claude. Formatar em R$ é só apresentação (regra 1 do
 * AGENTS.md): o cálculo fica em centavos inteiros, no core.
 */
import { assertCents, type Cents, type LocalDate, type YearMonth } from '@financas/core'

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const

/** 123456 → "R$ 1.234,56"; -3200 → "-R$ 32,00". Só com inteiros. */
export function formatBRL(cents: Cents): string {
  assertCents(cents)
  const negative = cents < 0
  const digits = String(Math.abs(cents)).padStart(3, '0')
  const integer = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const text = `R$ ${integer},${digits.slice(-2)}`
  return negative ? `-${text}` : text
}

/** "2026-12-14" → "14/12/2026". */
export function formatDate(date: LocalDate): string {
  const [year, month, day] = date.split('-')
  return `${day ?? ''}/${month ?? ''}/${year ?? ''}`
}

/** "2026-12" → "dezembro de 2026". */
export function formatMonth(month: YearMonth): string {
  const [year, number] = month.split('-')
  const name = MONTH_NAMES[Number(number) - 1] ?? month
  return `${name} de ${year ?? ''}`
}

/** Parte de um todo em porcentagem inteira, arredondada para baixo (sem float no valor). */
export function percentOf(part: Cents, whole: Cents): number {
  if (whole <= 0) return 0
  return Math.floor((part * 100) / whole)
}
