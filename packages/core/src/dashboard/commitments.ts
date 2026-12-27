/**
 * O que o app já sabe que sai todo mês (ADR 0055): contas cadastradas e o que se
 * repete no extrato. Serve à previsão do mês, que soma três parcelas sem contar
 * nada duas vezes: o que está marcado, estas contas enquanto estão em aberto e o
 * ritmo do resto. Por isso a mesma conta sai do ritmo dos meses anteriores.
 */
import type { YearMonth } from '../ledger/month.ts'
import { monthOf } from '../ledger/month.ts'
import type { Cents } from '../money.ts'
import { seriesKeyOf } from '../recurring/series.ts'
import type { LocalDate } from '../time.ts'

export interface OpenCommitment {
  label: string
  /** A que já venceu e não foi paga conta em hoje. */
  on: LocalDate
  /** Positivo. */
  cents: Cents
  /** null = conta cadastrada sem dizer de onde sai. */
  accountId: string | null
  /** Parcela que o banco ainda não trouxe: os planos já a contam pela fatura. */
  installment?: true
}

export interface MonthCommitments {
  month: YearMonth
  /** Ainda sai neste mês e não está lançado. No cartão também: é gasto do mês. */
  open: readonly OpenCommitment[]
  /** Todas as contas conhecidas, pagas ou não: o nome no extrato e quanto costumam ser. */
  known: readonly { seriesKey: string; cents: Cents }[]
  /** Lançamentos que a pessoa disse que pagaram uma conta. */
  paidIds: ReadonlySet<string>
}

/** O mínimo de um lançamento para saber se ele é uma conta conhecida. */
export interface CommittedRow {
  id: string
  occurredOn: LocalDate
  amountCents: Cents
  transferId: string | null
  description?: string
  installmentGroupId?: string | null
  installmentNumber?: number | null
}

/**
 * Os lançamentos que não contam no ritmo: um por mês de cada conta conhecida (o de
 * valor mais perto, porque no mesmo lugar pode haver compra avulsa) e as parcelas da
 * segunda em diante, que o app já sabe quando caem.
 */
export function committedRowIds(
  rows: readonly CommittedRow[],
  commitments: MonthCommitments,
): Set<string> {
  const ids = new Set<string>()
  const wanted = new Map(commitments.known.map((k) => [k.seriesKey, k.cents]))
  const best = new Map<string, { id: string; off: number }>()
  for (const row of rows) {
    if (row.transferId !== null || row.amountCents >= 0) continue
    if (
      commitments.paidIds.has(row.id) ||
      (row.installmentGroupId != null && (row.installmentNumber ?? 2) > 1)
    ) {
      ids.add(row.id)
      continue
    }
    const key = row.description === undefined ? null : seriesKeyOf(row.description)
    const cents = key === null ? undefined : wanted.get(key)
    if (key === null || cents === undefined) continue
    const slot = `${monthOf(row.occurredOn)}|${key}`
    const off = Math.abs(-row.amountCents - cents)
    const seen = best.get(slot)
    if (seen === undefined || off < seen.off) best.set(slot, { id: row.id, off })
  }
  for (const { id } of best.values()) ids.add(id)
  return ids
}
