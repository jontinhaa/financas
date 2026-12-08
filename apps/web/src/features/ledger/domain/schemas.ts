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
  isCardDay,
  isLocalDate,
  MAX_AMOUNT_CENTS,
  MAX_CARD_INSTALLMENTS,
  MIN_TRANSACTION_DATE,
  parseBRL,
  signedAmount,
  TRANSACTION_KINDS,
} from '@financas/core'
import { z } from 'zod'

import type { AccountInput, CardSettings, CategoryInput, TransactionInput } from './types.ts'

/**
 * Valor em reais digitado. `positive`: só aceita maior que zero (o sinal do
 * lançamento vem do tipo, gasto ou receita). Sem `required`, vazio vale zero.
 */
export function moneyText({ required, positive }: { required: boolean; positive: boolean }) {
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

/** Dia do mês escolhido num select ("" = não escolhido). Campo ausente também. */
const dayText = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v === '' ? null : Number(v)))
  .refine((v) => v === null || isCardDay(v), 'Escolha um dia de 1 a 31.')

/** Limite do cartão: vazio = não informado (null). */
const limitText = z
  .string()
  .optional()
  .transform((v) => v ?? '')
  .pipe(moneyText({ required: false, positive: true }))
  .transform((v) => (v === 0 ? null : v))

export const accountFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Dê um nome à conta.')
      .max(ACCOUNT_NAME_MAX_LENGTH, `No máximo ${ACCOUNT_NAME_MAX_LENGTH} caracteres.`),
    kind: z.enum(ACCOUNT_KINDS, 'Escolha o tipo da conta.'),
    openingBalance: moneyText({ required: false, positive: false }),
    // Só aparecem quando o tipo é cartão de crédito (ADR 0015).
    closingDay: dayText,
    dueDay: dayText,
    limit: limitText,
  })
  .superRefine((v, ctx) => {
    if (v.kind !== 'credit_card') return
    if (v.closingDay === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['closingDay'],
        message: 'Escolha o dia do fechamento.',
      })
    }
    if (v.dueDay === null) {
      ctx.addIssue({ code: 'custom', path: ['dueDay'], message: 'Escolha o dia do vencimento.' })
    } else if (v.dueDay === v.closingDay) {
      ctx.addIssue({
        code: 'custom',
        path: ['dueDay'],
        message: 'O vencimento cai em outro dia, depois do fechamento. Confira na fatura.',
      })
    }
  })
  .transform((v): AccountInput => {
    const card: CardSettings | null =
      v.kind === 'credit_card' && v.closingDay !== null && v.dueDay !== null
        ? { closingDay: v.closingDay, dueDay: v.dueDay, limitCents: v.limit }
        : null
    // No cartão, o campo é "fatura em aberto antes do app": é sempre dívida,
    // com ou sem o sinal de menos (o saldo do cartão fica negativo).
    const openingBalanceCents =
      v.kind === 'credit_card' && v.openingBalance !== 0
        ? -Math.abs(v.openingBalance)
        : v.openingBalance
    return { name: v.name, kind: v.kind, openingBalanceCents, card }
  })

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

const transactionFields = z.object({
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

const toTransactionInput = (v: z.output<typeof transactionFields>): TransactionInput => ({
  accountId: v.accountId,
  categoryId: v.categoryId,
  amountCents: signedAmount(v.kind, v.amount),
  occurredOn: v.occurredOn,
  description: v.description,
})

export const transactionFormSchema = transactionFields.transform(toTransactionInput)

/**
 * Formulário de lançamento com o campo "Parcelado em" (só em conta cartão,
 * só para gasto). Sem o campo, ou "1", é à vista. As parcelas em si são
 * calculadas pelo core (installmentSchedule) na hora de gravar.
 */
export const newTransactionFormSchema = transactionFields
  .extend({
    installments: z
      .string()
      .optional()
      .transform((v) => (v === undefined || v === '' ? 1 : Number(v)))
      .refine(
        (v) => Number.isInteger(v) && v >= 1 && v <= MAX_CARD_INSTALLMENTS,
        `Escolha de 1 a ${String(MAX_CARD_INSTALLMENTS)} parcelas.`,
      ),
  })
  .superRefine((v, ctx) => {
    if (v.installments === 1) return
    if (v.kind !== 'expense') {
      ctx.addIssue({
        code: 'custom',
        path: ['installments'],
        message: 'Parcelado vale só para gasto. Para receita, escolha à vista.',
      })
    } else if (v.amount < v.installments) {
      ctx.addIssue({
        code: 'custom',
        path: ['installments'],
        message:
          'Cada parcela precisa de pelo menos R$ 0,01. Aumente o valor ou diminua as parcelas.',
      })
    }
  })
  .transform((v) => ({ input: toTransactionInput(v), installments: v.installments }))
