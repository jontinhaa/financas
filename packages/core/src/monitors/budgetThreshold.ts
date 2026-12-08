/**
 * Jabuti: teto do orçamento em 80% e em 100% (ADR 0009 e 0016). Usa o mesmo
 * budgetProgress do painel: o aviso e a barra do Orçamento nunca discordam.
 *
 * Avisa só o nível mais alto: quem pulou de 50% para 120% recebe o de 100%,
 * não os dois. Subir o teto e passar de novo no mesmo mês não repete o aviso.
 */
import { budgetProgress, effectiveBudgets, spendingByCategory } from '../dashboard/budget.ts'
import { monthOf } from '../ledger/month.ts'
import type { MonitorContext } from './context.ts'
import type { BudgetThresholdPayload } from './payload.ts'
import type { MonitorInput } from './types.ts'

export interface BudgetThresholdFinding {
  dedupeKey: string
  payload: BudgetThresholdPayload
}

export function budgetThresholds(
  input: MonitorInput,
  context: MonitorContext,
): BudgetThresholdFinding[] {
  const month = monthOf(input.now.date)
  const spent = spendingByCategory(context.byMonth.get(month) ?? [], context.parents)
  const findings: BudgetThresholdFinding[] = []
  for (const item of budgetProgress(effectiveBudgets(month, input.budgets), spent)) {
    if (item.level === 'ok') continue
    const level = item.level === 'over' ? 100 : 80
    findings.push({
      dedupeKey: `budget:${item.categoryId}:${month}:${String(level)}`,
      payload: {
        type: 'budget_threshold',
        categoryId: item.categoryId,
        month,
        level,
        plannedCents: item.plannedCents,
        spentCents: item.spentCents,
      },
    })
  }
  return findings
}
