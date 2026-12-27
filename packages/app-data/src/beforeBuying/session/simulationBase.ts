/**
 * A base do "Cabe no bolso?" no app (ADR 0026): os cartões com os lançamentos
 * e os meses de histórico do painel. Quem calcula é o core (simulatePurchase);
 * aqui só se lê e se traduz. Nada é gravado.
 */
import {
  monthOf,
  monthOutlook,
  simulatePurchase,
  spendingPace,
  totalsOf,
  type Cents,
  type LocalDate,
  type MonthFlows,
  type PaymentSource,
  type Simulation,
  type SimulationCard,
} from '@financas/core'

import { isCardAccount, type CardAccount } from '../../card/session/useCardEntries.ts'
import { monthFlowsOf } from '../../dashboard/domain/buildDashboard.ts'
import { loadDashboardData } from '../../dashboard/session/loadDashboard.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Category, Transaction } from '../../ledger/domain/types.ts'

export interface SimulationBase {
  cards: CardAccount[]
  simulationCards: SimulationCard[]
  history: MonthFlows[]
  /** O mês corrente, com a mesma previsão do Início. null = sem meses anteriores. */
  current: { incomeCents: Cents; projectedCents: Cents } | null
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
        // Parcela que o banco ainda não trouxe também ocupa a fatura e o limite.
        installmentNumber: t.installment?.number ?? null,
        installmentCount: t.installment?.count ?? null,
        imported: t.bankDescription !== null,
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
  const loaded = await loadDashboardData(gateway, { ...input, month: monthOf(input.today) })
  if (!loaded.ok) return loaded
  const data = loaded.value
  const groupNames = new Map<string, string>()
  for (const t of data.cardTransactions) {
    if (t.installment !== null) groupNames.set(t.installment.groupId, t.description)
  }
  const month = monthOf(input.today)
  const { current, history, open } = monthFlowsOf({
    ...data,
    month,
    categories: input.categories,
  })
  const { projectedCents } = monthOutlook(
    spendingPace({ month, flows: current, history, today: input.today, open }),
  )
  return ok({
    cards,
    simulationCards: cards.map((c) => toSimulationCard(c, data.cardTransactions)),
    history,
    current:
      projectedCents === null
        ? null
        : { incomeCents: totalsOf(current).incomeCents, projectedCents },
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
    ...(base.current !== null && { current: base.current }),
    today,
  })
}
