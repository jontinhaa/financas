/**
 * Validação de entrada de lançamento e de saldo inicial (Zod). Separado de
 * transaction.ts para o Zod não entrar na carga inicial do app; quem valida
 * entrada de fora (formulário, bot, importação) importa daqui.
 */
import { z } from 'zod'

import { isLocalDate } from '../time.ts'
import { DESCRIPTION_MAX_LENGTH, MAX_AMOUNT_CENTS, MIN_TRANSACTION_DATE } from './transaction.ts'

const amountSchema = z
  .number()
  .refine((v) => Number.isSafeInteger(v), 'valor precisa ser inteiro em centavos')
  .refine((v) => v !== 0, 'valor não pode ser zero')
  .refine((v) => Math.abs(v) <= MAX_AMOUNT_CENTS, 'valor acima do limite')

/**
 * Entrada de um lançamento, venha de onde vier (tela, bot, importação).
 * O que chega do navegador ou do bot é só entrada a validar (AGENTS.md).
 */
export const transactionInputSchema = z.strictObject({
  accountId: z.uuid(),
  categoryId: z.uuid().nullable(),
  amountCents: amountSchema,
  occurredOn: z
    .string()
    .refine(isLocalDate, 'data inválida')
    .refine((v) => v >= MIN_TRANSACTION_DATE, 'data antes de 2000'),
  description: z.string().trim().min(1, 'descrição vazia').max(DESCRIPTION_MAX_LENGTH),
})

export type TransactionInput = z.output<typeof transactionInputSchema>

/** Saldo inicial de uma conta: pode ser negativo (conta que já começa no vermelho). */
export const openingBalanceSchema = z
  .number()
  .refine((v) => Number.isSafeInteger(v), 'valor precisa ser inteiro em centavos')
  .refine((v) => Math.abs(v) <= MAX_AMOUNT_CENTS, 'valor acima do limite')
