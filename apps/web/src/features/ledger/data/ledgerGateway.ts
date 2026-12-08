/**
 * Porta dos dados de contas, categorias e lançamentos (portas e adaptadores).
 *
 * A interface só conhece esta interface. O adaptador real é
 * supabaseLedgerGateway.ts; os testes de tela usam um falso, em memória.
 * Quem filtra por pessoa é a RLS do banco: nenhum método recebe user_id.
 */
import type { ImportFormat, LocalDate, YearMonth } from '@financas/core'

import type { LedgerResult } from '../domain/errors.ts'
import type {
  Account,
  AccountInput,
  AmountRow,
  Category,
  CategoryInput,
  CategoryRule,
  ImportOutcome,
  ImportRecord,
  ImportRowInput,
  ReviewConfirmation,
  RuleLesson,
  Tag,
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

  /** Grava as linhas de um extrato de uma vez; hash repetido é ignorado. */
  importTransactions: (
    accountId: string,
    format: ImportFormat,
    rows: readonly ImportRowInput[],
  ) => Promise<LedgerResult<ImportOutcome>>
  /** As importações mais recentes primeiro (no máximo 20). */
  listImports: () => Promise<LedgerResult<ImportRecord[]>>
  /** Apaga a importação e, junto, todos os lançamentos dela. */
  deleteImport: (id: string) => Promise<LedgerResult<void>>

  /** Toda a fila de revisão, do mais recente ao mais antigo. */
  listPendingReview: () => Promise<LedgerResult<Transaction[]>>
  countPendingReview: () => Promise<LedgerResult<number>>
  /**
   * Lançamentos que não vieram de extrato, nas contas e no período pedidos:
   * candidatos a "já lancei isso à mão".
   */
  listManualTransactions: (
    accountIds: readonly string[],
    from: LocalDate,
    to: LocalDate,
  ) => Promise<LedgerResult<Transaction[]>>
  /** Confirma os pendentes e aprende as regras; devolve quantos confirmou. */
  confirmReview: (items: readonly ReviewConfirmation[]) => Promise<LedgerResult<number>>
  /**
   * "É o mesmo": o importado fica com as tags do manual, e o manual sai. A
   * categoria é a escolhida na tela ou, sem ela, a do manual; sem nenhuma, o
   * importado continua na fila. Devolve se o importado foi confirmado.
   */
  mergeDuplicate: (
    importedId: string,
    manualId: string,
    categoryId: string | null,
  ) => Promise<LedgerResult<boolean>>

  listRules: () => Promise<LedgerResult<CategoryRule[]>>
  learnRules: (lessons: readonly RuleLesson[]) => Promise<LedgerResult<void>>
  updateRule: (id: string, categoryId: string) => Promise<LedgerResult<void>>
  deleteRule: (id: string) => Promise<LedgerResult<void>>

  /** Em ordem de nome. */
  listTags: () => Promise<LedgerResult<Tag[]>>
  createTag: (name: string) => Promise<LedgerResult<Tag>>
  deleteTag: (id: string) => Promise<LedgerResult<void>>
  /** Troca a lista inteira de tags do lançamento (até 10). */
  setTransactionTags: (
    transactionId: string,
    tagIds: readonly string[],
  ) => Promise<LedgerResult<void>>
}
