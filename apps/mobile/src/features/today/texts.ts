import { formatBRL } from '@financas/app-data/lib/format.ts'
import { plural } from '@financas/app-data/import/domain/importText.ts'
import {
  billsRightAfter,
  freeChoices,
  monthName,
  sumCents,
  type FreeKind,
  type FreeMoney,
  type LocalDate,
  type NextStep,
  type TrailDay,
} from '@financas/core'

import { daysAway, onDay, relativeDay as day } from '../ledger/days.ts'

/** O próximo passo em uma frase, com o verbo do que fazer. */
export function stepText(
  step: NextStep,
  today: LocalDate,
): { title: string; detail: string; action: string } | null {
  switch (step.code) {
    case 'refused_entries':
      return {
        title: plural(step.count, 'lançamento não subiu', 'lançamentos não subiram'),
        detail: 'O servidor recusou. Está guardado no celular até você corrigir.',
        action: 'Ver o que houve',
      }
    case 'overdue_card':
      return {
        title: `A fatura ${step.name} venceu`,
        detail: `Faltam ${formatBRL(step.cents)} desde ${day(step.dueOn, today)}. Cada dia soma juros.`,
        action: 'Abrir a fatura',
      }
    case 'short':
      return {
        title: `Vai faltar ${formatBRL(step.missingCents)}`,
        detail: `Pelo que está previsto, o saldo fica negativo ${onDay(step.on, today)}.`,
        action: 'Ver o que sai até lá',
      }
    case 'due_soon': {
      const name = step.item.source === 'statement' ? `Fatura ${step.item.label}` : step.item.label
      return {
        title:
          step.item.lateSince === undefined
            ? `${name} sai ${onDay(step.item.on, today)}`
            : `${name} venceu ${since(step.item.lateSince, today)}`,
        detail: `${step.item.estimated ? 'Perto de ' : ''}${formatBRL(-step.item.amountCents)}`,
        action: step.item.source === 'bill' ? 'Marcar como paga' : 'Já paguei',
      }
    }
    case 'review':
      return {
        title: plural(step.count, 'lançamento para conferir', 'lançamentos para conferir'),
        detail: 'Vieram do extrato. Com a categoria certa, os painéis dizem a verdade.',
        action: 'Conferir',
      }
    case 'close_month':
      return {
        title: `Fechar ${monthName(step.month)}`,
        detail: 'Veja como foi e combine um foco para este mês.',
        action: 'Fechar o mês',
      }
    case 'plan_ready':
      return {
        title: `Já dá para comprar: ${step.title}`,
        detail: 'Sem mexer na sua reserva.',
        action: 'Ver o plano',
      }
    case 'set_aside':
      return {
        title: `Separe ${formatBRL(step.cents)} para ${step.title}`,
        detail: 'Cabe no mês, já descontadas as contas.',
        action: 'Ver o plano',
      }
    case 'all_good':
      return null
  }
}

/** "venceu ontem", "venceu há 3 dias": cabe numa linha, e a data está na tela da conta. */
const since = (date: LocalDate, today: LocalDate) =>
  day(date, today) === 'ontem' ? 'ontem' : daysAway(date, today)

export function freeDetail(free: FreeMoney, today: LocalDate): string {
  if (free.shortOn !== null) return `O saldo fica negativo ${onDay(free.shortOn, today)}.`
  if (free.freeCents <= 0) return 'O que há na conta já tem destino.'
  const bills = billsRightAfter(free)
  const [bill] = bills
  if (bill !== undefined) {
    const total = formatBRL(-sumCents(bills.map((b) => b.amountCents)))
    const what =
      bills.length === 1
        ? `A fatura de ${total} vence ${onDay(bill.on, today)}.`
        : `As faturas que vencem logo depois somam ${total}.`
    const keeping = freeChoices(free).find((c) => c.kind === 'keeping')
    return keeping !== undefined && keeping.freeCents < 0
      ? `${what} Para guardar tudo, faltam ${formatBRL(-keeping.freeCents)}.`
      : what
  }
  return 'Já descontadas as contas que vêm aí.'
}

/** O nome de cada "livre por dia", igual em toda tela. */
export const FREE_NAMES: Record<FreeKind, string> = {
  plain: 'Livre por dia',
  keeping: 'Guardando a fatura',
  leaving: 'Deixando a fatura',
}

export function trailDayText(d: TrailDay, today: LocalDate): string {
  const text = day(d.on, today)
  return `${text.charAt(0).toLocaleUpperCase('pt-BR')}${text.slice(1)}: ${formatBRL(d.cents)}`
}
