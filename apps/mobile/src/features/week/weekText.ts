import { formatBRL } from '@financas/app-data/lib/format.ts'
import { sumCents, type LocalDate, type WeekReview } from '@financas/core'

import { shortDay } from '../ledger/days.ts'

/** "21 a 25 de dez"; quando vira o mês, "28 de dez a 1 de jan". */
export const spanText = (from: LocalDate, to: LocalDate): string =>
  from.slice(0, 7) === to.slice(0, 7)
    ? `${String(Number(from.slice(8)))} a ${shortDay(to)}`
    : `${shortDay(from)} a ${shortDay(to)}`

/** Diferença menor que 5% é ruído, não novidade. */
const SAME = 0.05

export function weekSentence(week: WeekReview): string {
  const { normalCents, spentCents } = week
  if (normalCents === null) return 'Com mais algumas semanas, eu comparo com o seu normal.'
  const diff = sumCents([spentCents, -normalCents])
  if (Math.abs(diff) <= normalCents * SAME) return 'Foi uma semana normal para você.'
  const until = week.complete ? '' : ' até este dia'
  return `${formatBRL(Math.abs(diff))} ${diff > 0 ? 'acima' : 'abaixo'} do seu normal${until}.`
}
