/**
 * "E se eu comprar?" (ADR 0046): o que uma compra de hoje faz com os planos.
 * A compra entra no histórico como se já tivesse acontecido, e a conta dos
 * planos é refeita inteira. Nada é gravado.
 */
import type { CardCycle } from '../../card/cycle.ts'
import { installmentSchedule } from '../../card/installments.ts'
import type { InsightRow } from '../../insights/input.ts'
import type { YearMonth } from '../../ledger/month.ts'
import type { Cents } from '../../money.ts'
import { evaluatePlans } from './evaluate.ts'
import type { PlansEvaluation, PlansInput, Verdict } from './types.ts'

export interface HypotheticalPurchase {
  /** Valor total, positivo. */
  cents: Cents
  /** 1 = à vista. Mais que isso, só em cartão. */
  installments: number
  accountId: string
}

export interface PlanImpact {
  planId: string
  title: string
  before: { verdict: Verdict; month: YearMonth | null }
  after: { verdict: Verdict; month: YearMonth | null }
  /**
   * Meses que a data atrasa. null = tinha data e perde; zero = não muda.
   */
  delayMonths: number | null
}

const HYPOTHETICAL = 'compra-em-teste'

function rowsOf(input: PlansInput, purchase: HypotheticalPurchase): InsightRow[] {
  const { today, accounts } = input.insights
  const cycle: CardCycle | null = accounts.find((a) => a.id === purchase.accountId)?.card ?? null
  const base = {
    accountId: purchase.accountId,
    categoryId: null,
    transferId: null,
    description: HYPOTHETICAL,
    bankDescription: null,
    status: 'confirmed' as const,
  }
  if (cycle === null || purchase.installments === 1) {
    return [
      {
        ...base,
        id: HYPOTHETICAL,
        occurredOn: today,
        amountCents: -purchase.cents,
        installmentGroupId: null,
        installmentNumber: null,
        installmentCount: null,
      },
    ]
  }
  return installmentSchedule({
    purchasedOn: today,
    totalCents: -purchase.cents,
    count: purchase.installments,
    cycle,
  }).map((p, i) => ({
    ...base,
    id: `${HYPOTHETICAL}-${String(i + 1)}`,
    occurredOn: p.occurredOn,
    amountCents: p.amountCents,
    installmentGroupId: HYPOTHETICAL,
    installmentNumber: i + 1,
    installmentCount: purchase.installments,
  }))
}

const monthIndex = (m: YearMonth) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))

function delayOf(before: YearMonth | null, after: YearMonth | null): number | null {
  if (before === null) return 0
  if (after === null) return null
  return Math.max(monthIndex(after) - monthIndex(before), 0)
}

/** `current` é a avaliação de hoje, se a tela já tem: evita refazer a conta. */
export function purchaseImpact(
  input: PlansInput,
  purchase: HypotheticalPurchase,
  current: PlansEvaluation = evaluatePlans(input),
): PlanImpact[] {
  const bought = rowsOf(input, purchase)
  const after = evaluatePlans({
    ...input,
    insights: { ...input.insights, rows: [...input.insights.rows, ...bought] },
    extraIds: new Set(bought.map((r) => r.id)),
  })
  return current.plans.flatMap((plan) => {
    const next = after.plans.find((p) => p.planId === plan.planId)
    // Sem resposta antes, não há o que atrasar.
    if (next === undefined || plan.verdict === 'need_data') return []
    const before = { verdict: plan.verdict, month: plan.scenarios.likely.month }
    const then = { verdict: next.verdict, month: next.scenarios.likely.month }
    return [
      {
        planId: plan.planId,
        title: plan.title,
        before,
        after: then,
        delayMonths: delayOf(before.month, then.month),
      },
    ]
  })
}
