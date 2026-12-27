/** Metas com o que cada fechamento já anotou nelas. */
import { normalizeText, progressPercent, sumCents, type Cents } from '@financas/core'

import type { LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../ledger/domain/errors.ts'
import type { Goal, GoalAllocation } from '../ledger/domain/types.ts'

export const GOAL_NAME_MAX_LENGTH = 40

export interface GoalProgress {
  goal: Goal
  savedCents: Cents
  /** Quanto falta; null = meta sem valor. */
  missingCents: Cents | null
  /** 0 a 100 (progressPercent): 99,9% ainda não chegou. null = meta sem valor. */
  percent: number | null
  /** Do mês mais novo ao mais antigo. */
  months: GoalAllocation[]
}

export function goalProgress(goal: Goal, allocations: readonly GoalAllocation[]): GoalProgress {
  const months = allocations
    .filter((a) => a.goalId === goal.id)
    .sort((a, b) => b.month.localeCompare(a.month))
  const savedCents = sumCents(months.map((a) => a.amountCents))
  const target = goal.targetCents
  return {
    goal,
    savedCents,
    missingCents: target === null ? null : Math.max(sumCents([target, -savedCents]), 0),
    percent: target === null ? null : Math.min(progressPercent(savedCents, target), 100),
    months,
  }
}

/**
 * A meta que é a própria reserva de emergência: a tela a mostra junto da reserva que os
 * planos protegem, e não como mais um desejo com R$ 0,00 (ADR 0055).
 */
export function splitReserve(goals: readonly GoalProgress[]): {
  reserve: GoalProgress | null
  others: GoalProgress[]
} {
  const reserve =
    goals.find((g) =>
      /^(minha )?reserva( de emergencia| financeira)?$/.test(normalizeText(g.goal.name)),
    ) ?? null
  return { reserve, others: goals.filter((g) => g !== reserve) }
}

/** As metas em andamento, da mais antiga para a mais nova. */
export async function loadGoals(
  gateway: Pick<LedgerGateway, 'listGoals' | 'listGoalAllocations'>,
): Promise<LedgerResult<GoalProgress[]>> {
  const [goals, allocations] = await Promise.all([
    gateway.listGoals(),
    gateway.listGoalAllocations(),
  ])
  if (!goals.ok) return goals
  if (!allocations.ok) return allocations
  return ok(goals.value.filter((g) => !g.archived).map((g) => goalProgress(g, allocations.value)))
}
