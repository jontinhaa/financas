/**
 * Foco do mês (ADR 0028): a primeira regra própria (`alert_rules.kind =
 * 'custom'`). "Delivery no máximo 4 vezes em dezembro". A categoria vai por
 * id, para renomear não quebrar o foco. Objeto estrito: o motor só lê campos
 * conhecidos e nunca executa nada vindo do jsonb.
 */
import { z } from 'zod'

import { isYearMonth } from '../ledger/month.ts'

export const FOCUS_MAX_COUNT = 31

export const focusFilterSchema = z.strictObject({
  type: z.literal('focus'),
  month: z.string().refine(isYearMonth, 'mês inválido'),
  categoryId: z.uuid(),
  maxCount: z.number().int().min(1).max(FOCUS_MAX_COUNT),
})

export type FocusFilter = z.infer<typeof focusFilterSchema>
