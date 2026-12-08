/**
 * Formas dos dados de contas, categorias e lançamentos que a interface usa.
 * O adaptador do Supabase converte as linhas do banco (snake_case) para estas.
 */
import type {
  ACCOUNT_KINDS,
  Cents,
  LocalDate,
  TransactionInput,
  TransactionKind,
} from '@financas/core'

export type AccountKind = (typeof ACCOUNT_KINDS)[number]

export interface Account {
  id: string
  name: string
  kind: AccountKind
  openingBalanceCents: Cents
  /** null = ativa. */
  archivedAt: string | null
}

export interface AccountInput {
  name: string
  kind: AccountKind
  openingBalanceCents: Cents
}

export interface Category {
  id: string
  name: string
  kind: TransactionKind
  /** null = categoria de primeiro nível. */
  parentId: string | null
  archivedAt: string | null
}

export interface CategoryInput {
  name: string
  kind: TransactionKind
  parentId: string | null
}

export type TransactionSource = 'manual' | 'import' | 'telegram' | 'app_chat'

export interface Transaction {
  id: string
  accountId: string
  categoryId: string | null
  /** Negativo = saída, positivo = entrada. */
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  source: TransactionSource
  status: 'pending_review' | 'confirmed'
  createdAt: string
}

/** Só o necessário para somar o saldo de cada conta. */
export interface AmountRow {
  accountId: string
  amountCents: Cents
}

export type { TransactionInput }
