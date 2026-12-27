/** O que o Fechamento grava além dos tetos: a meta da sobra e o foco (ADR 0028). */
import type { Cents, YearMonth } from '@financas/core'

import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'

export type GoalChoice = { kind: 'existing'; goalId: string } | { kind: 'new'; name: string }

export async function saveGoal(
  gateway: LedgerGateway,
  choice: GoalChoice,
  month: YearMonth,
  amountCents: Cents,
): Promise<LedgerResult<void>> {
  let goalId: string
  if (choice.kind === 'existing') {
    goalId = choice.goalId
  } else {
    // Tentar de novo depois de uma falha não cria a mesma meta duas vezes.
    const goals = await gateway.listGoals()
    if (!goals.ok) return goals
    const key = choice.name.trim().toLocaleLowerCase('pt-BR')
    const same = goals.value.find(
      (g) => !g.archived && g.name.trim().toLocaleLowerCase('pt-BR') === key,
    )
    if (same !== undefined) {
      goalId = same.id
    } else {
      const created = await gateway.createGoal(choice.name)
      if (!created.ok) return created
      goalId = created.value.id
    }
  }
  return gateway.setMonthGoal(goalId, month, amountCents)
}

export async function undoGoal(
  gateway: LedgerGateway,
  month: YearMonth,
): Promise<LedgerResult<void>> {
  const found = await gateway.getGoalAllocation(month)
  if (!found.ok) return found
  return found.value === null ? ok(undefined) : gateway.deleteGoalAllocation(found.value.id)
}

export async function undoFocus(
  gateway: LedgerGateway,
  month: YearMonth,
): Promise<LedgerResult<void>> {
  const found = await gateway.getMonthFocus(month)
  if (!found.ok) return found
  return found.value === null ? ok(undefined) : gateway.deleteMonthFocus(found.value.id)
}
