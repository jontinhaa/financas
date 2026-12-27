/**
 * Do banco para a conta (ADR 0042): junta o desejo da geladeira, a linha do
 * plano, os depósitos e a meta ligada num PlanInput, conferindo com Zod o que
 * é livre (detalhes e propostas em JSON).
 */
import { z } from 'zod'

import { isYearMonth, monthOf } from '../../ledger/month.ts'
import { MAX_AMOUNT_CENTS } from '../../ledger/transaction.ts'
import { sumCents, type Cents } from '../../money.ts'
import type { LocalDate } from '../../time.ts'
import {
  COST_LINE_IDS,
  PLAN_KINDS,
  PRICE_SOURCES,
  type PlanInput,
  type PlanSettings,
} from './types.ts'

const cents = z.number().int().min(0).max(MAX_AMOUNT_CENTS)
const positive = z.number().int().min(1).max(MAX_AMOUNT_CENTS)
const months = z.number().int().min(1).max(420)

export const planDetailsSchema = z
  .strictObject({
    condition: z.enum(['new', 'used']),
    modelYear: z.number().int().min(1900).max(2100),
    kmPerMonth: z.number().int().min(0).max(30000),
    kmPerLiterTenths: z.number().int().min(10).max(1000),
    fuelPricePerLiterCents: z.number().int().min(1).max(10000),
    priceGrowthYearlyBp: z.number().int().min(-5000).max(10000),
    costs: z.partialRecord(z.enum(COST_LINE_IDS), cents),
  })
  .partial()

export const planOffersSchema = z
  .array(
    z.discriminatedUnion('mode', [
      z.strictObject({
        mode: z.literal('card'),
        installments: z.number().int().min(1).max(48),
        totalCents: positive,
      }),
      z.strictObject({
        mode: z.literal('financing'),
        downPaymentCents: cents,
        monthlyRateBp: z.number().int().min(0).max(3000),
        months,
      }),
      z.strictObject({
        mode: z.literal('consortium'),
        feeBp: z.number().int().min(0).max(10000),
        months,
      }),
    ]),
  )
  .max(6)

/** Uma linha de purchase_plans com o desejo dela, em camelCase. */
export interface StoredPlan {
  wishId: string
  title: string
  amountCents: Cents
  kind: string
  priority: number
  priceSource: string
  priceAsOf: LocalDate
  /** Primeiro dia do mês. */
  targetMonth: LocalDate | null
  targetIsFirm: boolean
  tradeInCents: Cents
  savedElsewhereCents: Cents
  chosenMonthlyCents: Cents | null
  details: unknown
  offers: unknown
}

export interface StoredDeposit {
  wishId: string
  /** Negativo = tirou do plano. */
  amountCents: Cents
}

/** A sobra que o Fechamento mandou para a meta deste plano. */
export interface StoredGoalAllocation {
  wishId: string
  amountCents: Cents
}

export function planFromStored(
  row: StoredPlan,
  deposits: readonly StoredDeposit[],
  allocations: readonly StoredGoalAllocation[] = [],
): PlanInput {
  const target = row.targetMonth === null ? null : monthOf(row.targetMonth)
  const deposited = sumCents(
    [...deposits, ...allocations].filter((d) => d.wishId === row.wishId).map((d) => d.amountCents),
  )
  const kind = z.enum(PLAN_KINDS).safeParse(row.kind)
  const source = z.enum(PRICE_SOURCES).safeParse(row.priceSource)
  // JSON que não confere (versão nova do app, linha antiga) vira vazio: o
  // plano segue com as suposições, que aparecem como suposições.
  const details = planDetailsSchema.safeParse(row.details)
  const offers = planOffersSchema.safeParse(row.offers)
  return {
    id: row.wishId,
    title: row.title,
    kind: kind.success ? kind.data : 'generic',
    priority: row.priority,
    price: {
      cents: row.amountCents,
      source: source.success ? source.data : 'typed',
      asOf: row.priceAsOf,
    },
    targetMonth: target !== null && isYearMonth(target) ? target : null,
    targetIsFirm: row.targetIsFirm,
    tradeInCents: row.tradeInCents,
    savedElsewhereCents: row.savedElsewhereCents,
    depositedCents: Math.max(deposited, 0),
    chosenMonthlyCents: row.chosenMonthlyCents,
    details: details.success ? stripUndefined(details.data) : {},
    offers: offers.success ? offers.data : [],
  }
}

/** exactOptionalPropertyTypes: campo ausente é diferente de campo undefined. */
function stripUndefined(details: z.infer<typeof planDetailsSchema>): PlanInput['details'] {
  return Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined))
}

export const DEFAULT_PLAN_SETTINGS: PlanSettings = {
  reserveMonths: null,
  incomeCents: null,
  spendingCents: null,
  state: 'PA',
}
