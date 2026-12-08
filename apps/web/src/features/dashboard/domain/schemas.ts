/**
 * Formulário "Alguém vai te devolver?" (Zod). O valor vira centavos pelo
 * parseBRL do core (regra 1 do AGENTS.md). O teto (o que sobra do gasto) é
 * conferido de novo pelo banco.
 */
import { DEBTOR_NAME_MAX_LENGTH, type Cents } from '@financas/core'
import { z } from 'zod'

import { moneyText } from '../../ledger/domain/schemas.ts'

export function reimbursementFormSchema(availableCents: Cents) {
  return z
    .object({
      debtorName: z
        .string()
        .transform((v) => v.trim().replace(/\s+/g, ' '))
        .pipe(
          z
            .string()
            .min(1, 'Diga quem vai te devolver.')
            .max(
              DEBTOR_NAME_MAX_LENGTH,
              `Nome com até ${String(DEBTOR_NAME_MAX_LENGTH)} caracteres.`,
            ),
        ),
      amount: moneyText({ required: true, positive: true }).refine(
        (cents) => cents <= availableCents,
        'Passa do que sobra do gasto. Diminua o valor.',
      ),
    })
    .transform((v) => ({ debtorName: v.debtorName, amountCents: v.amount }))
}
