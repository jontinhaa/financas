/**
 * A base do "Cabe no bolso?" no app (ADR 0026): os cartões com os lançamentos
 * e os meses de histórico do painel. Quem calcula é o core (simulatePurchase);
 * aqui só se lê e se traduz. Nada é gravado.
 */
import {
  monthOf,
  purchaseHistory,
  simulatePurchase,
  type Cents,
  type LocalDate,
  type MonthFlows,
  type PaymentSource,
  type Simulation,
  type SimulationCard,
} from '@financas/core'

import { isCardAccount, type CardAccount } from '../../card/session/useCardEntries.ts'
import { loadDashboardData } from '../../dashboard/session/loadDashboard.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Category, Transaction } from '../../ledger/domain/types.ts'

export interface SimulationBase {
  cards: CardAccount[]
  simulationCards: SimulationCard[]
  history: MonthFlows[]
  /** Nome da compra parcelada, pelo grupo (para "o celular acaba em março"). */
  groupNames: Map<string, string>
}

function toSimulationCard(card: CardAccount, entries: readonly Transaction[]): SimulationCard {
  return {
    id: card.id,
    cycle: card.card,
    openingBalanceCents: card.openingBalanceCents,
    limitCents: card.card.limitCents,
    entries: entries
      .filter((t) => t.accountId === card.id)
      .map((t) => ({
        occurredOn: t.occurredOn,
        amountCents: t.amountCents,
        transferId: t.transferId,
        installmentGroupId: t.installment?.groupId ?? null,
        ...(t.installment === null ? {} : { description: t.description }),
      })),
  }
}

export async function loadSimulationBase(
  gateway: LedgerGateway,
  input: { accounts: readonly Account[]; categories: readonly Category[]; today: LocalDate },
): Promise<LedgerResult<SimulationBase>> {
  const cards = input.accounts.filter(
    (a): a is CardAccount => a.archivedAt === null && isCardAccount(a),
  )
  const loaded = await loadDashboardData(
    gateway,
    monthOf(input.today),
    cards.map((c) => c.id),
  )
  if (!loaded.ok) return loaded
  const data = loaded.value
  const groupNames = new Map<string, string>()
  for (const t of data.cardTransactions) {
    if (t.installment !== null) groupNames.set(t.installment.groupId, t.description)
  }
  return ok({
    cards,
    simulationCards: cards.map((c) => toSimulationCard(c, data.cardTransactions)),
    history: purchaseHistory({
      rows: data.transactions,
      categories: input.categories,
      reimbursements: data.reimbursements,
      today: input.today,
      firstActivity: data.firstActivity,
    }),
    groupNames,
  })
}

export function simulate(
  base: SimulationBase,
  plan: { totalCents: Cents; installments: number; cardId: string | null },
  today: LocalDate,
): Simulation {
  const source: PaymentSource =
    plan.cardId === null ? { kind: 'cash' } : { kind: 'card', cardId: plan.cardId }
  return simulatePurchase({
    plan: { totalCents: plan.totalCents, installments: plan.installments, purchasedOn: today },
    source,
    cards: base.simulationCards,
    history: base.history,
    today,
  })
}
