/**
 * Reembolsos a receber (ADR 0016): "Fulano me deve R$ 40". O que ainda não
 * foi recebido, somado por pessoa.
 */
import { assertCents, sumCents, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'

/** Tamanho máximo do nome de quem deve (igual ao banco). */
export const DEBTOR_NAME_MAX_LENGTH = 60

export interface Receivable {
  debtorName: string
  amountCents: Cents
  /** null = ainda não recebido. */
  settledOn: LocalDate | null
}

export interface DebtorTotal {
  /** Nome como a pessoa escreveu da primeira vez (a soma ignora maiúsculas e espaços). */
  debtorName: string
  owedCents: Cents
  /** Quantos reembolsos em aberto. */
  count: number
}

export interface ReceivablesSummary {
  totalCents: Cents
  byDebtor: DebtorTotal[]
}

/** "  Lia  Moraes " e "lia moraes" são a mesma pessoa. */
export function debtorKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
}

/** Quanto cada pessoa ainda deve, de quem deve mais para quem deve menos. */
export function openReceivables(items: readonly Receivable[]): ReceivablesSummary {
  const byKey = new Map<string, { debtorName: string; values: Cents[] }>()
  for (const item of items) {
    assertCents(item.amountCents, 'reembolso')
    if (item.settledOn !== null) continue
    const key = debtorKey(item.debtorName)
    const entry = byKey.get(key)
    if (entry === undefined) {
      byKey.set(key, {
        debtorName: item.debtorName.trim().replace(/\s+/g, ' '),
        values: [item.amountCents],
      })
    } else {
      entry.values.push(item.amountCents)
    }
  }
  const byDebtor = [...byKey.values()]
    .map(({ debtorName, values }) => ({
      debtorName,
      owedCents: sumCents(values),
      count: values.length,
    }))
    .sort((a, b) => b.owedCents - a.owedCents || a.debtorName.localeCompare(b.debtorName, 'pt-BR'))
  return { totalCents: sumCents(byDebtor.map((d) => d.owedCents)), byDebtor }
}
