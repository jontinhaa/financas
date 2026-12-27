/**
 * Formulários do "Antes de comprar" (ADR 0026), em Zod. O valor vira
 * centavos pelo parseBRL do core, nunca por float (regra 1 do AGENTS.md).
 */
import {
  MAX_SIMULATED_INSTALLMENTS,
  MIN_SIMULATED_INSTALLMENTS,
  WISH_TITLE_MAX_LENGTH,
} from '@financas/core'
import { z } from 'zod'

import { moneyText } from '../../ledger/domain/schemas.ts'

const installmentsText = z
  .string()
  .trim()
  .regex(
    /^\d{1,2}$/,
    `Use de ${String(MIN_SIMULATED_INSTALLMENTS)} a ${String(MAX_SIMULATED_INSTALLMENTS)} parcelas.`,
  )
  .transform(Number)
  .refine(
    (n) => n >= MIN_SIMULATED_INSTALLMENTS && n <= MAX_SIMULATED_INSTALLMENTS,
    `Use de ${String(MIN_SIMULATED_INSTALLMENTS)} a ${String(MAX_SIMULATED_INSTALLMENTS)} parcelas.`,
  )

/** "cash" = à vista na conta; senão, o id do cartão. */
export const CASH = 'cash'

export const simulateFormSchema = z
  .object({
    amount: moneyText({ required: true, positive: true }),
    installments: installmentsText,
    source: z.union([z.literal(CASH), z.uuid('Escolha o cartão.')]),
    cash: moneyText({ required: false, positive: true }),
  })
  // O core recusa parcela abaixo de 1 centavo (R$ 0,30 em 48x).
  .refine((v) => v.source === CASH || v.amount >= v.installments, {
    error: 'Com esse valor, a parcela fica abaixo de 1 centavo.',
    path: ['installments'],
  })
  .transform((v) => ({
    totalCents: v.amount,
    // À vista na conta é sempre uma parcela só.
    installments: v.source === CASH ? 1 : v.installments,
    cardId: v.source === CASH ? null : v.source,
    cashCents: v.cash === 0 ? null : v.cash,
  }))

export type SimulateForm = z.output<typeof simulateFormSchema>

export const wishFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Diga o que é (um fone, um tênis).')
      .max(WISH_TITLE_MAX_LENGTH, `Até ${String(WISH_TITLE_MAX_LENGTH)} letras.`),
    amount: moneyText({ required: true, positive: true }),
  })
  .transform((v) => ({ title: v.title, amountCents: v.amount }))
