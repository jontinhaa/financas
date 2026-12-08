/**
 * Listas de tipos usadas no banco, na interface e no bot. Ficam num módulo sem
 * Zod: quem só precisa da lista (o adaptador do app, por exemplo) não carrega
 * a biblioteca de validação junto.
 */
export const ACCOUNT_KINDS = ['checking', 'savings', 'credit_card', 'cash', 'wallet'] as const
export type AccountKind = (typeof ACCOUNT_KINDS)[number]

export const TRANSACTION_KINDS = ['expense', 'income'] as const
/** Gasto ou receita. É também o tipo das categorias. */
export type TransactionKind = (typeof TRANSACTION_KINDS)[number]
