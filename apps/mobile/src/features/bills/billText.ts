import { formatBRL } from '@financas/app-data/lib/format.ts'
import { monthName, monthOf, type Bill, type BillDue, type LocalDate } from '@financas/core'

import { daysAway, onDay, relativeDay } from '../ledger/days.ts'

/** Linha de baixo de um vencimento: em que pé está. */
export function dueDetail(due: BillDue, today: LocalDate): string {
  switch (due.state) {
    case 'paid':
      return due.charge === null
        ? 'Paga'
        : due.charge.occurredOn > today
          ? `Já marcada para ${relativeDay(due.charge.occurredOn, today)}`
          : `Paga ${onDay(due.charge.occurredOn, today)}${due.marked ? '' : ', achei no extrato'}`
    case 'skipped':
      return 'Neste mês não tem'
    case 'late':
      return `Venceu ${onDay(due.dueOn, today)}`
    case 'due':
      return `Vence ${onDay(due.dueOn, today)}${due.estimated ? ', valor estimado' : ''}`
  }
}

/** Na lista, a data já está no quadro ao lado: aqui, quanto falta ou quanto passou. */
export function dueRow(due: BillDue, today: LocalDate): string {
  if (due.state === 'late') return `Atrasada ${daysAway(due.dueOn, today)}`
  if (due.state !== 'due') return dueDetail(due, today)
  return `Vence ${daysAway(due.dueOn, today)}${due.estimated ? ', estimado' : ''}`
}

export function repeatText(bill: Pick<Bill, 'cadence' | 'firstDueOn' | 'endsOn'>): string {
  const day = String(Number(bill.firstDueOn.slice(8, 10)))
  const until =
    bill.endsOn === null
      ? ''
      : `, até ${monthName(monthOf(bill.endsOn))} de ${bill.endsOn.slice(0, 4)}`
  switch (bill.cadence) {
    case 'once':
      return 'Uma vez só'
    case 'monthly':
      return `Todo dia ${day}${until}`
    case 'yearly':
      return `Todo ano, em ${day} de ${monthName(monthOf(bill.firstDueOn))}${until}`
  }
}

export const amountText = (bill: Pick<Bill, 'amountCents' | 'varies'>): string =>
  bill.varies ? `Perto de ${formatBRL(bill.amountCents)}` : formatBRL(bill.amountCents)
