/** O que o app guarda de um plano de compra (ADR 0042), em camelCase. */
import type {
  Cents,
  LocalDate,
  PaymentOffer,
  PlanDetails,
  PlanKind,
  PlanSettings,
  PriceSource,
  StoredGoalAllocation,
  StoredPlan,
} from '@financas/core'

export interface PlanFields {
  kind: PlanKind
  /** 1 = o primeiro da fila. */
  priority: number
  priceSource: PriceSource
  priceAsOf: LocalDate
  /** Primeiro dia do mês; null = sem data. */
  targetMonth: LocalDate | null
  targetIsFirm: boolean
  tradeInCents: Cents
  savedElsewhereCents: Cents
  chosenMonthlyCents: Cents | null
  details: PlanDetails
  offers: readonly PaymentOffer[]
}

/**
 * A linha como veio do banco. O que é livre (detalhes, propostas e retrato) só
 * é conferido em loadPlans: o adaptador entra na carga inicial do site e não
 * pode trazer o Zod junto (ADR 0013).
 */
export interface PlanRow extends Omit<StoredPlan, 'title' | 'amountCents'> {
  lastSnapshot: unknown
}

/** O nome e o preço moram no desejo. */
export interface PlanWish {
  id: string
  title: string
  amountCents: Cents
}

export interface PlanDeposit {
  id: string
  wishId: string
  /** Negativo = tirou do plano. */
  amountCents: Cents
  happenedOn: LocalDate
}

/** O que a pessoa responde uma vez e vale para todos os planos. */
export type StoredPlanSettings = Omit<PlanSettings, 'state'>

export interface PlanBook {
  available: boolean
  plans: PlanRow[]
  deposits: PlanDeposit[]
  /** A sobra que o Fechamento mandou para a meta de um plano. */
  allocations: StoredGoalAllocation[]
  settings: StoredPlanSettings
}

export interface PlanSaved {
  /** false = o banco ainda não guarda os detalhes: só o nome e o preço ficaram. */
  details: boolean
}

export const NO_PLAN_SETTINGS: StoredPlanSettings = {
  reserveMonths: null,
  incomeCents: null,
  spendingCents: null,
}
