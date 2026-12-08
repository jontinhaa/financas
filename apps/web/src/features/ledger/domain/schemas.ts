/**
 * Validação dos formulários de contas, categorias e lançamentos (Zod), com
 * mensagens em pt-BR. Os campos chegam como texto; o valor em reais vira
 * centavos pelo parseBRL do core, nunca por float (regra 1 do AGENTS.md).
 */
import {
  ACCOUNT_KINDS,
  ACCOUNT_NAME_MAX_LENGTH,
  CATEGORY_NAME_MAX_LENGTH,
  DESCRIPTION_MAX_LENGTH,
  isLocalDate,
  MAX_AMOUNT_CENTS,
  MIN_TRANSACTION_DATE,
  parseBRL,
  signedAmount,
  TRANSACTION_KINDS,
} from '@financas/core'
import { z } from 'zod'

import type { AccountInput, CategoryInput, TransactionInput } from './types.ts'

/**
 * Valor em reais digitado. `positive`: só aceita maior que zero (o sinal do
 * lançamento vem do tipo, gasto ou receita). Sem `required`, vazio vale zero.
 */
function moneyText({ required, positive }: { required: boolean; positive: boolean }) {
  return z.string().transform((value, ctx) => {
    const text = value.trim()
    if (text === '') {
      if (!required) return 0
      ctx.addIssue({ code: 'custom', message: 'Informe o valor.' })
      return z.NEVER
    }
    const cents = parseBRL(text)
    if (cents === null) {
      ctx.addIssue({ code: 'custom', message: 'Valor não reconhecido. Use, por exemplo, 32,50.' })
      return z.NEVER
    }
    if (positive && cents < 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Digite o valor sem sinal. Gasto ou receita, você escolhe acima.',
      })
      return z.NEVER
    }
    if (positive && cents === 0) {
      ctx.addIssue({ code: 'custom', message: 'O valor precisa ser maior que zero.' })
      return z.NEVER
    }
    if (Math.abs(cents) > MAX_AMOUNT_CENTS) {
      ctx.addIssue({ code: 'custom', message: 'Valor acima de R$ 1 bilhão. Confira os dígitos.' })
      return z.NEVER
    }
    return cents
  })
}

/** Select com opção vazia: "" vira null; qualquer outra coisa precisa ser um id. */
const optionalId = z
  .string()
  .transform((v) => (v === '' ? null : v))
  .pipe(z.uuid('Escolha uma opção da lista.').nullable())

export const accountFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Dê um nome à conta.')
      .max(ACCOUNT_NAME_MAX_LENGTH, `No máximo ${ACCOUNT_NAME_MAX_LENGTH} caracteres.`),
    kind: z.enum(ACCOUNT_KINDS, 'Escolha o tipo da conta.'),
    openingBalance: moneyText({ required: false, positive: false }),
  })
  .transform((v): AccountInput => ({
    name: v.name,
    kind: v.kind,
    openingBalanceCents: v.openingBalance,
  }))

export const categoryFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Dê um nome à categoria.')
      .max(CATEGORY_NAME_MAX_LENGTH, `No máximo ${CATEGORY_NAME_MAX_LENGTH} caracteres.`),
    kind: z.enum(TRANSACTION_KINDS, 'Escolha gasto ou receita.'),
    parentId: optionalId,
  })
  .transform((v): CategoryInput => ({ name: v.name, kind: v.kind, parentId: v.parentId }))

export const transactionFormSchema = z
  .object({
    kind: z.enum(TRANSACTION_KINDS, 'Escolha gasto ou receita.'),
    amount: moneyText({ required: true, positive: true }),
    description: z
      .string()
      .trim()
      .min(1, 'Descreva o lançamento. Ex.: almoço, mercado, salário.')
      .max(DESCRIPTION_MAX_LENGTH, `No máximo ${DESCRIPTION_MAX_LENGTH} caracteres.`),
    occurredOn: z
      .string()
      .refine(isLocalDate, 'Escolha uma data válida.')
      .refine((v) => v >= MIN_TRANSACTION_DATE, 'Datas antes de 2000 não são aceitas.'),
    accountId: z.uuid('Escolha a conta.'),
    categoryId: optionalId,
  })
  .transform((v): TransactionInput => ({
    accountId: v.accountId,
    categoryId: v.categoryId,
    amountCents: signedAmount(v.kind, v.amount),
    occurredOn: v.occurredOn,
    description: v.description,
  }))
