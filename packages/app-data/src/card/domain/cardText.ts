/**
 * Textos do cartão e da fatura, em pt-BR e no tom do app: curtos, com o
 * número e o próximo passo.
 */
import type { Cents, LocalDate, StatementStatus, StatementSummary, YearMonth } from '@financas/core'

import { formatBRL, formatMonth, formatShortDay } from '../../lib/format.ts'
import type { InstallmentInfo } from '../../ledger/domain/types.ts'

export const STATUS_LABELS: Record<StatementStatus, string> = {
  future: 'Futura',
  open: 'Aberta',
  closed: 'Fechada',
  paid: 'Paga',
  overdue: 'Vencida',
}

/** Fundo do selo de cada situação (tokens do design system). */
export const STATUS_CHIP: Record<StatementStatus, string> = {
  future: 'bg-muted text-muted-foreground',
  open: 'bg-muted',
  closed: 'bg-warning-soft',
  paid: 'bg-muted text-muted-foreground',
  overdue: 'bg-destructive-soft',
}

/** "Fatura de março de 2027" (o mês do vencimento). */
export function statementTitle(month: YearMonth): string {
  return `Fatura de ${formatMonth(month)}`
}

/** "28 de dez", sem o ponto da abreviação: a frase já termina com o dela. */
const day = (date: LocalDate) => formatShortDay(date).replace(/\.$/, '')

/** Uma frase com o que importa da fatura e o próximo passo. */
export function statementSentence(s: StatementSummary): string {
  const due = day(s.dueOn)
  switch (s.status) {
    case 'future':
      return `Começa em ${day(s.opensOn)}, fecha em ${day(s.closesOn)} e vence em ${due}.`
    case 'open':
      return `Aberta até ${day(s.closesOn)}. Vence em ${due}.`
    case 'closed':
      return `Fechou. Vence em ${due}: falta pagar ${formatBRL(s.remainingCents)}.`
    case 'overdue':
      return `Venceu em ${due} e falta pagar ${formatBRL(s.remainingCents)}. Pague para não acumular juros.`
    case 'paid':
      return s.totalCents > 0 ? 'Paga. Nada a fazer aqui.' : 'Sem nada a pagar.'
  }
}

/** "2/10" */
export function installmentLabel(info: InstallmentInfo): string {
  return `${String(info.number)}/${String(info.count)}`
}

/**
 * Prévia das parcelas (valores sem sinal): "3× de R$ 33,33" quando todas são
 * iguais; senão "1ª de R$ 33,34 + 2× de R$ 33,33" (o centavo que sobra vai
 * para a 1ª, ADR 0005).
 */
export function installmentsPreview(amounts: readonly Cents[]): string {
  const [first, second] = amounts.map((v) => Math.abs(v))
  if (first === undefined) return ''
  if (second === undefined || first === second) {
    return `${String(amounts.length)}× de ${formatBRL(first)}`
  }
  return `1ª de ${formatBRL(first)} + ${String(amounts.length - 1)}× de ${formatBRL(second)}`
}
