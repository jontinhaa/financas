/**
 * Conteúdo de cada aviso (coluna alerts.payload). Só ids, datas e centavos:
 * o texto sai do catálogo (catalog.ts) na hora de mostrar, e a descrição do
 * lançamento continua só no lançamento. O app e o bot leem o payload por este
 * schema e ignoram o que não bater, em vez de mostrar texto quebrado.
 */
import { z } from 'zod'

import { isYearMonth } from '../ledger/month.ts'
import { FEE_KINDS } from '../recurring/fees.ts'
import { isCents } from '../money.ts'
import { isLocalDate } from '../time.ts'

const cents = z.number().refine(isCents, 'precisa ser um inteiro em centavos')
const positiveCents = cents.refine((v) => v > 0, 'precisa ser maior que zero')
const localDate = z.string().refine(isLocalDate, 'data inválida')
const yearMonth = z.string().refine(isYearMonth, 'mês inválido')

/** Quantas categorias um aviso cita no máximo, para caber numa mensagem. */
export const MAX_ITEMS_PER_ALERT = 3

const categoryDelta = z.strictObject({
  categoryId: z.uuid(),
  currentCents: cents,
  averageCents: cents,
})
export type CategoryDelta = z.infer<typeof categoryDelta>

const duplicateCharge = z.strictObject({
  type: z.literal('duplicate_charge'),
  accountId: z.uuid(),
  amountCents: positiveCents,
  transactions: z.tuple([
    z.strictObject({ id: z.uuid(), occurredOn: localDate }),
    z.strictObject({ id: z.uuid(), occurredOn: localDate }),
  ]),
})

const unusualSpend = z.strictObject({
  type: z.literal('unusual_spend'),
  transactionId: z.uuid(),
  categoryId: z.uuid(),
  occurredOn: localDate,
  amountCents: positiveCents,
  /** Média por lançamento da categoria nos meses anteriores. */
  typicalCents: positiveCents,
})

const budgetThreshold = z.strictObject({
  type: z.literal('budget_threshold'),
  categoryId: z.uuid(),
  month: yearMonth,
  level: z.union([z.literal(80), z.literal(100)]),
  plannedCents: positiveCents,
  spentCents: cents,
})

const trends = z.strictObject({
  type: z.literal('trends'),
  month: yearMonth,
  /** Último dia comparado (a quinzena vai do dia 1 até ele). */
  untilDay: z.number().int().min(1).max(31),
  items: z.array(categoryDelta).min(1).max(MAX_ITEMS_PER_ALERT),
})

const monthlyClose = z.strictObject({
  type: z.literal('monthly_close'),
  month: yearMonth,
  spentCents: cents,
  incomeCents: cents,
  /** Gasto médio dos meses anteriores; null = sem histórico. */
  averageSpentCents: cents.nullable(),
  up: z.array(categoryDelta).max(MAX_ITEMS_PER_ALERT),
  down: z.array(categoryDelta).max(MAX_ITEMS_PER_ALERT),
  overBudget: z
    .array(z.strictObject({ categoryId: z.uuid(), plannedCents: positiveCents, spentCents: cents }))
    .max(MAX_ITEMS_PER_ALERT),
  /** Gasto do mês que começa se seguir a média; null = sem histórico. */
  nextMonthEstimateCents: cents.nullable(),
})

const wishCheck = z.strictObject({
  type: z.literal('wish_check'),
  wishId: z.uuid(),
  amountCents: positiveCents,
  /** O dia em que a geladeira pergunta (também é a chave do aviso). */
  remindOn: localDate,
})

const recurringChange = z.strictObject({
  type: z.literal('recurring_change'),
  /** price = a cobrança subiu; new = segunda cobrança de algo que começou agora. */
  change: z.enum(['price', 'new']),
  transactionId: z.uuid(),
  previousTransactionId: z.uuid(),
  amountCents: positiveCents,
  previousAmountCents: positiveCents,
  /** Quando a próxima cobrança deve vir. */
  nextOn: localDate,
})

const annualBill = z.strictObject({
  type: z.literal('annual_bill'),
  seriesId: z.uuid(),
  /** A cobrança do ano passado, para mostrar o nome; null se foi apagada. */
  transactionId: z.uuid().nullable(),
  amountCents: positiveCents,
  lastOn: localDate,
  /** Quando deve vir (também é a chave do aviso). */
  dueOn: localDate,
})

/** IOF não vira aviso: só entra na soma do Raio-X. */
export const ALERTED_FEE_KINDS = FEE_KINDS.filter((k) => k !== 'iof')

const feeSpotted = z.strictObject({
  type: z.literal('fee_spotted'),
  transactionId: z.uuid(),
  kind: z.enum(ALERTED_FEE_KINDS),
  amountCents: positiveCents,
  occurredOn: localDate,
})

const monthFocus = z.strictObject({
  type: z.literal('month_focus'),
  month: yearMonth,
  categoryId: z.uuid(),
  count: z.number().int().min(1),
  maxCount: z.number().int().min(1).max(31),
  spentCents: cents.refine((v) => v >= 0, 'não pode ser negativo'),
  /** 'at' = chegou ao limite; 'over' = passou. */
  stage: z.enum(['at', 'over']),
  /** Dias que faltavam para o mês virar quando o aviso nasceu. */
  daysLeft: z.number().int().min(0).max(30),
})

export const alertPayloadSchema = z.discriminatedUnion('type', [
  duplicateCharge,
  unusualSpend,
  budgetThreshold,
  trends,
  monthlyClose,
  wishCheck,
  recurringChange,
  annualBill,
  feeSpotted,
  monthFocus,
])

export type AlertPayload = z.infer<typeof alertPayloadSchema>
export type DuplicateChargePayload = z.infer<typeof duplicateCharge>
export type UnusualSpendPayload = z.infer<typeof unusualSpend>
export type BudgetThresholdPayload = z.infer<typeof budgetThreshold>
export type TrendsPayload = z.infer<typeof trends>
export type MonthlyClosePayload = z.infer<typeof monthlyClose>
export type WishCheckPayload = z.infer<typeof wishCheck>
export type RecurringChangePayload = z.infer<typeof recurringChange>
export type AnnualBillPayload = z.infer<typeof annualBill>
export type FeeSpottedPayload = z.infer<typeof feeSpotted>
export type MonthFocusPayload = z.infer<typeof monthFocus>
