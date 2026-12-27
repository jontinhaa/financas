/**
 * Formulário do plano para sair das dívidas (ADR 0027), em Zod. O valor vira
 * centavos pelo parseBRL e a taxa vira pontos-base pelo core, sem float
 * (regra 1 do AGENTS.md). Nada daqui é gravado.
 */
import { parseMonthlyRateBp, type Debt } from '@financas/core'
import { z } from 'zod'

import { moneyText } from '../../ledger/domain/schemas.ts'

/** Dívidas no plano, no máximo. */
export const MAX_DEBTS = 3

const rateText = z.string().transform((value, ctx) => {
  const bp = parseMonthlyRateBp(value)
  if (bp === null) {
    ctx.addIssue({ code: 'custom', message: 'Use a taxa ao mês, por exemplo 12,99.' })
    return z.NEVER
  }
  return bp
})

/** O formulário com `count` dívidas: balance0, rate0, balance1... e payment. */
export function payoffFormSchema(count: number) {
  const shape: Record<string, z.ZodType> = {
    payment: moneyText({ required: true, positive: true }),
  }
  for (let i = 0; i < count; i++) {
    shape[`balance${String(i)}`] = moneyText({ required: true, positive: true })
    shape[`rate${String(i)}`] = rateText
  }
  return z.object(shape).transform((v) => {
    const values = v as Record<string, number>
    const debts: Debt[] = []
    for (let i = 0; i < count; i++) {
      debts.push({
        id: String(i),
        balanceCents: values[`balance${String(i)}`] ?? 0,
        monthlyRateBp: values[`rate${String(i)}`] ?? 0,
      })
    }
    return { debts, monthlyPaymentCents: values.payment ?? 0 }
  })
}

export type PayoffForm = z.output<ReturnType<typeof payoffFormSchema>>
