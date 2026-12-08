/**
 * Filtro das regras de alerta (ADR 0009, coluna alert_rules.filter).
 *
 * O banco só garante que o filtro é um objeto pequeno; o formato é este.
 * Objeto estrito: chave desconhecida é erro, para um filtro digitado errado não
 * virar, em silêncio, "sem filtro" (e alertar sobre tudo).
 */
import { z } from 'zod'

import { isCents } from '../money.ts'

const centsSchema = z.number().refine(isCents, 'precisa ser um inteiro em centavos')

export const ACCOUNT_KINDS = ['checking', 'savings', 'credit_card', 'cash', 'wallet'] as const

export const alertRuleFilterSchema = z
  .strictObject({
    /** Nomes de categoria como a pessoa escreveu; o core resolve para ids. */
    categoryNames: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    accountKinds: z.array(z.enum(ACCOUNT_KINDS)).max(ACCOUNT_KINDS.length).optional(),
    /** Valor absoluto mínimo e máximo do lançamento, em centavos. */
    minAmountCents: centsSchema.refine((v) => v >= 0, 'não pode ser negativo').optional(),
    maxAmountCents: centsSchema.refine((v) => v >= 0, 'não pode ser negativo').optional(),
    descriptionContains: z.string().trim().min(1).max(40).optional(),
  })
  .refine(
    (f) =>
      f.minAmountCents === undefined ||
      f.maxAmountCents === undefined ||
      f.minAmountCents <= f.maxAmountCents,
    { error: 'o mínimo passa do máximo', path: ['maxAmountCents'] },
  )

export type AlertRuleFilter = z.infer<typeof alertRuleFilterSchema>
