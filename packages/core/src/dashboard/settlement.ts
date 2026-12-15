/**
 * Baixa sugerida do reembolso (ADR 0028): quando entra um Pix do mesmo valor
 * depois do gasto, o app pergunta "É o Pix da Bia?". O app sugere e a pessoa
 * decide (ADR 0014): nada aqui grava nem dá baixa sozinho.
 *
 * Regras, sem IA: valor exatamente igual, entrada entre o dia do gasto e
 * SETTLEMENT_WINDOW_DAYS depois, entrada ainda sem quitar nada e par que a
 * pessoa não recusou. O nome de quem deve só é comparado aqui, no aparelho.
 */
import { normalizeText } from '../import/normalize.ts'
import type { Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'
import { debtorKey } from './receivables.ts'

export const SETTLEMENT_WINDOW_DAYS = 60

export interface OpenReimbursement {
  id: string
  debtorName: string
  amountCents: Cents
  /** Dia do gasto de origem. */
  expenseOn: LocalDate
}

export interface IncomeCandidate {
  id: string
  amountCents: Cents
  occurredOn: LocalDate
  description: string
}

export interface SettlementSuggestion {
  incomeId: string
  /** Um id: "É o Pix da Bia?". Vários (pessoas diferentes): "De quem é?". */
  reimbursementIds: string[]
}

export interface SettlementOptions {
  /** Pares recusados, no formato `${reimbursementId}:${incomeId}`. */
  dismissed?: ReadonlySet<string>
  /** Entradas que já quitaram algum reembolso. */
  usedIncomeIds?: ReadonlySet<string>
}

export function dismissedPairKey(reimbursementId: string, incomeId: string): string {
  return `${reimbursementId}:${incomeId}`
}

/** "Lia Moraes" aparece em "PIX RECEBIDO LIA M SOUZA": basta o primeiro nome. */
function nameInDescription(debtorName: string, description: string): boolean {
  const first = normalizeText(debtorName).split(' ')[0] ?? ''
  if (first.length < 3) return false
  return normalizeText(description).split(' ').includes(first)
}

export function settlementSuggestions(
  open: readonly OpenReimbursement[],
  incomes: readonly IncomeCandidate[],
  options: SettlementOptions = {},
): SettlementSuggestion[] {
  const dismissed = options.dismissed ?? new Set<string>()
  const used = options.usedIncomeIds ?? new Set<string>()
  const claimed = new Set<string>()
  const byAge = [...open].sort(
    (a, b) => a.expenseOn.localeCompare(b.expenseOn) || a.id.localeCompare(b.id),
  )
  const suggestions: SettlementSuggestion[] = []

  const sortedIncomes = [...incomes].sort(
    (a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id),
  )
  for (const income of sortedIncomes) {
    if (used.has(income.id) || income.amountCents <= 0) continue
    const eligible = byAge.filter(
      (r) =>
        !claimed.has(r.id) &&
        r.amountCents === income.amountCents &&
        income.occurredOn >= r.expenseOn &&
        income.occurredOn <= addDays(r.expenseOn, SETTLEMENT_WINDOW_DAYS) &&
        !dismissed.has(dismissedPairKey(r.id, income.id)),
    )
    if (eligible.length === 0) continue

    const named = eligible.filter((r) => nameInDescription(r.debtorName, income.description))
    const pool = named.length > 0 ? named : eligible
    // Uma opção por pessoa: o reembolso mais antigo dela.
    const perDebtor = new Map<string, OpenReimbursement>()
    for (const r of pool) {
      const key = debtorKey(r.debtorName)
      if (!perDebtor.has(key)) perDebtor.set(key, r)
    }
    const chosen = [...perDebtor.values()]
    for (const r of chosen) claimed.add(r.id)
    suggestions.push({ incomeId: income.id, reimbursementIds: chosen.map((r) => r.id) })
  }
  return suggestions
}
