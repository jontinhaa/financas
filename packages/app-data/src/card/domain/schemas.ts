/**
 * Formulário de pagamento da fatura (Zod). O valor vira centavos pelo
 * parseBRL do core, nunca por float (regra 1 do AGENTS.md).
 */
import { isLocalDate, MIN_TRANSACTION_DATE } from '@financas/core'
import { z } from 'zod'

import { moneyText } from '../../ledger/domain/schemas.ts'

export const payFormSchema = z
  .object({
    fromAccountId: z.uuid('Escolha a conta de onde sai o pagamento.'),
    amount: moneyText({ required: true, positive: true }),
    occurredOn: z
      .string()
      .refine(isLocalDate, 'Escolha uma data válida.')
      .refine((v) => v >= MIN_TRANSACTION_DATE, 'Datas antes de 2000 não são aceitas.'),
  })
  .transform((v) => ({
    fromAccountId: v.fromAccountId,
    amountCents: v.amount,
    occurredOn: v.occurredOn,
  }))
