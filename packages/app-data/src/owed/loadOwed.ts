/** Quem te deve (ADR 0016, 0028 e 0048): em aberto por pessoa, sugestões de baixa e recebidos. */
import {
  addDays,
  debtorKey,
  dismissedPairKey,
  settlementSuggestions,
  sumCents,
  type Cents,
  type LocalDate,
  type SettlementSuggestion,
} from '@financas/core'

import type { LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../ledger/domain/errors.ts'
import type { Reimbursement, Transaction } from '../ledger/domain/types.ts'

/** Entradas dos últimos dias que podem quitar um reembolso. */
const INCOME_WINDOW_DAYS = 90
/** Recebidos mostrados para desfazer. */
const SETTLED_LIMIT = 20

export interface OwedItem {
  reimbursement: Reimbursement
  /** O gasto de origem; undefined = não deu para achar. */
  expense: Transaction | undefined
  /** A entrada que quitou. */
  income: Transaction | undefined
}

export interface Owed {
  totalCents: Cents
  /** Por pessoa, na ordem de quem apareceu primeiro. */
  people: { name: string; totalCents: Cents; items: OwedItem[] }[]
  settled: OwedItem[]
  suggestions: SettlementSuggestion[]
  /** Entrou menos do que a pessoa deve, com o nome dela: pode ser uma parte. */
  parts: { reimbursement: Reimbursement; income: Transaction }[]
  /** Entradas livres para dar baixa, da mais nova para a mais antiga. */
  incomes: Transaction[]
}

export async function loadOwed(
  gateway: LedgerGateway,
  { today, dismissed }: { today: LocalDate; dismissed: ReadonlySet<string> },
): Promise<LedgerResult<Owed>> {
  const [found, recent] = await Promise.all([
    gateway.listReimbursements(),
    gateway.listTransactionsBetween(addDays(today, -INCOME_WINDOW_DAYS), addDays(today, 1)),
  ])
  if (!found.ok) return found
  if (!recent.ok) return recent
  const linked = await gateway.listTransactionsByIds(
    found.value.flatMap((r) =>
      r.settledTransactionId === null
        ? [r.expenseTransactionId]
        : [r.expenseTransactionId, r.settledTransactionId],
    ),
  )
  if (!linked.ok) return linked
  const byId = new Map(linked.value.map((t) => [t.id, t]))
  const itemOf = (reimbursement: Reimbursement): OwedItem => ({
    reimbursement,
    expense: byId.get(reimbursement.expenseTransactionId),
    income:
      reimbursement.settledTransactionId === null
        ? undefined
        : byId.get(reimbursement.settledTransactionId),
  })
  const open = found.value.filter((r) => r.settledOn === null)
  const used = new Set(found.value.flatMap((r) => r.settledTransactionId ?? []))
  const incomes = recent.value.filter(
    (t) => t.amountCents > 0 && t.transferId === null && !used.has(t.id),
  )
  const groups = new Map<string, OwedItem[]>()
  for (const r of open) {
    const key = debtorKey(r.debtorName)
    groups.set(key, [...(groups.get(key) ?? []), itemOf(r)])
  }
  return ok({
    totalCents: sumCents(open.map((r) => r.amountCents)),
    people: [...groups.values()].map((items) => ({
      name: items[0]?.reimbursement.debtorName ?? '',
      totalCents: sumCents(items.map((i) => i.reimbursement.amountCents)),
      items,
    })),
    settled: found.value
      .filter((r) => r.settledOn !== null)
      .slice(0, SETTLED_LIMIT)
      .map(itemOf),
    parts: partsOf(open, incomes, byId, dismissed),
    suggestions: settlementSuggestions(
      open.flatMap((r) => {
        const expense = byId.get(r.expenseTransactionId)
        return expense === undefined
          ? []
          : [
              {
                id: r.id,
                debtorName: r.debtorName,
                amountCents: r.amountCents,
                expenseOn: expense.occurredOn,
              },
            ]
      }),
      incomes,
      { dismissed, usedIncomeIds: used },
    ),
    incomes,
  })
}

const firstWord = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim().split(/\s+/)[0] ??
  ''

/** Uma pergunta por entrada, só com uma dívida em aberto da pessoa: com duas, não dá para saber de qual. */
function partsOf(
  open: readonly Reimbursement[],
  incomes: readonly Transaction[],
  byId: ReadonlyMap<string, Transaction>,
  dismissed: ReadonlySet<string>,
): Owed['parts'] {
  return open.flatMap((r) => {
    const name = firstWord(r.debtorName)
    const expense = byId.get(r.expenseTransactionId)
    const alone = open.filter((o) => firstWord(o.debtorName) === name).length === 1
    if (name.length < 3 || expense === undefined || !alone) return []
    const income = incomes.find(
      (t) =>
        t.amountCents < r.amountCents &&
        t.occurredOn >= expense.occurredOn &&
        !dismissed.has(dismissedPairKey(r.id, t.id)) &&
        t.description.split(/\s+/).some((word) => firstWord(word) === name),
    )
    return income === undefined ? [] : [{ reimbursement: r, income }]
  })
}

/**
 * As entradas que podem ser deste reembolso, a mais provável primeiro: nome
 * de quem deve na descrição, depois o valor mais perto. Nada vem escolhido, e
 * o salário (muito maior que a dívida) fica no fim (falha K).
 */
export function likelyIncomes(item: Reimbursement, incomes: readonly Transaction[]): Transaction[] {
  const name = firstWord(item.debtorName)
  const named = (t: Transaction) =>
    name.length >= 3 && t.description.split(/\s+/).some((word) => firstWord(word) === name)
  const gap = (t: Transaction) => Math.abs(t.amountCents - item.amountCents)
  return [...incomes].sort(
    (a, b) => Number(named(b)) - Number(named(a)) || gap(a) - gap(b) || (a.id < b.id ? -1 : 1),
  )
}
