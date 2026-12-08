/**
 * Porta dos dados de contas, categorias e lançamentos (portas e adaptadores).
 *
 * A interface só conhece esta interface. O adaptador real é
 * supabaseLedgerGateway.ts; os testes de tela usam um falso, em memória.
 * Quem filtra por pessoa é a RLS do banco: nenhum método recebe user_id.
 */
import type { YearMonth } from '@financas/core'

import type { LedgerResult } from '../domain/errors.ts'
import type {
  Account,
  AccountInput,
  AmountRow,
  Category,
  CategoryInput,
  Transaction,
  TransactionInput,
} from '../domain/types.ts'

export interface LedgerGateway {
  /** Ativas e arquivadas, em ordem de nome. */
  listAccounts: () => Promise<LedgerResult<Account[]>>
  createAccount: (input: AccountInput) => Promise<LedgerResult<Account>>
  updateAccount: (id: string, input: AccountInput) => Promise<LedgerResult<void>>
  setAccountArchived: (id: string, archived: boolean) => Promise<LedgerResult<void>>
  /** Só apaga conta sem lançamentos (account_has_transactions). */
  deleteAccount: (id: string) => Promise<LedgerResult<void>>

  /** Ativas e arquivadas. */
  listCategories: () => Promise<LedgerResult<Category[]>>
  createCategory: (input: CategoryInput) => Promise<LedgerResult<Category>>
  /** O tipo (gasto ou receita) não muda depois de criada. */
  updateCategory: (
    id: string,
    input: Pick<CategoryInput, 'name' | 'parentId'>,
  ) => Promise<LedgerResult<void>>
  setCategoryArchived: (id: string, archived: boolean) => Promise<LedgerResult<void>>

  /** Lançamentos do mês (calendário de Belém), do mais recente ao mais antigo. */
  listMonthTransactions: (month: YearMonth) => Promise<LedgerResult<Transaction[]>>
  listRecentTransactions: (limit: number) => Promise<LedgerResult<Transaction[]>>
  getTransaction: (id: string) => Promise<LedgerResult<Transaction>>
  /** Todos os valores, de todas as contas, para o core somar os saldos. */
  listAllAmounts: () => Promise<LedgerResult<AmountRow[]>>
  createTransaction: (input: TransactionInput) => Promise<LedgerResult<Transaction>>
  updateTransaction: (id: string, input: TransactionInput) => Promise<LedgerResult<void>>
  deleteTransaction: (id: string) => Promise<LedgerResult<void>>
}
