/**
 * Adaptador falso da porta LedgerGateway, em memória, para os testes de tela.
 *
 * Imita as regras do banco que a interface precisa tratar: nome único entre as
 * contas ativas, conta com lançamentos não é excluída, árvore de categorias de
 * um nível do mesmo tipo e a validação de entrada do core.
 */
import { monthRange, transactionInputSchema, type YearMonth } from '@financas/core'

import type { LedgerGateway } from '../features/ledger/data/ledgerGateway.ts'
import {
  fail,
  ok,
  type LedgerErrorCode,
  type LedgerResult,
} from '../features/ledger/domain/errors.ts'
import type {
  Account,
  AccountInput,
  Category,
  CategoryInput,
  Transaction,
  TransactionInput,
} from '../features/ledger/domain/types.ts'

const DEFAULT_CATEGORIES: [string, Category['kind']][] = [
  ['Mercado', 'expense'],
  ['Alimentação', 'expense'],
  ['Transporte', 'expense'],
  ['Salário', 'income'],
  ['Freela', 'income'],
]

const sameName = (a: string, b: string) =>
  a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR')

export class FakeLedgerGateway implements LedgerGateway {
  accounts: Account[] = []
  categories: Category[] = DEFAULT_CATEGORIES.map(([name, kind]) => ({
    id: crypto.randomUUID(),
    name,
    kind,
    parentId: null,
    archivedAt: null,
  }))
  transactions: Transaction[] = []
  /** A próxima chamada (qualquer uma) falha com este código. */
  failNext: LedgerErrorCode | null = null
  private clock = 0

  private respond<T>(run: () => LedgerResult<T>): Promise<LedgerResult<T>> {
    if (this.failNext !== null) {
      const error = this.failNext
      this.failNext = null
      return Promise.resolve(fail(error))
    }
    return Promise.resolve(run())
  }

  /** Conta pronta para os testes. */
  addAccount(input: Partial<AccountInput> & { archived?: boolean } = {}): Account {
    const account: Account = {
      id: crypto.randomUUID(),
      name: input.name ?? 'Inter',
      kind: input.kind ?? 'checking',
      openingBalanceCents: input.openingBalanceCents ?? 0,
      archivedAt: input.archived === true ? '2026-12-01T12:00:00Z' : null,
    }
    this.accounts.push(account)
    return account
  }

  addTransaction(
    input: Omit<TransactionInput, 'categoryId'> & { categoryId?: string | null },
  ): Transaction {
    const transaction: Transaction = {
      id: crypto.randomUUID(),
      categoryId: null,
      ...input,
      source: 'manual',
      status: 'confirmed',
      createdAt: new Date(Date.UTC(2026, 11, 1) + this.clock++ * 1000).toISOString(),
    }
    this.transactions.push(transaction)
    return transaction
  }

  category(name: string): Category {
    const found = this.categories.find((c) => c.name === name)
    if (found === undefined) throw new Error(`categoria ${name} não existe no fake`)
    return found
  }

  private accountNameTaken(name: string, exceptId?: string): boolean {
    return this.accounts.some(
      (a) => a.archivedAt === null && a.id !== exceptId && sameName(a.name, name),
    )
  }

  private categoryNameTaken(name: string, kind: Category['kind'], exceptId?: string): boolean {
    return this.categories.some(
      (c) =>
        c.archivedAt === null && c.kind === kind && c.id !== exceptId && sameName(c.name, name),
    )
  }

  /** Mesmas regras do trigger check_category_tree. */
  private treeError(self: { id?: string; kind: Category['kind']; parentId: string | null }) {
    if (self.parentId === null) return null
    const parent = this.categories.find((c) => c.id === self.parentId)
    if (parent === undefined) return 'not_found' as const
    if (parent.parentId !== null) return 'category_depth' as const
    if (parent.kind !== self.kind) return 'category_kind' as const
    if (self.id !== undefined && this.categories.some((c) => c.parentId === self.id)) {
      return 'category_depth' as const
    }
    return null
  }

  private sorted(list: Transaction[]): Transaction[] {
    return [...list].sort(
      (a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt),
    )
  }

  listAccounts = () =>
    this.respond(() => ok([...this.accounts].sort((a, b) => a.name.localeCompare(b.name))))

  createAccount = (input: AccountInput) =>
    this.respond((): LedgerResult<Account> => {
      if (this.accountNameTaken(input.name)) return fail('duplicate_account')
      return ok(this.addAccount(input))
    })

  updateAccount = (id: string, input: AccountInput) =>
    this.respond((): LedgerResult<void> => {
      const account = this.accounts.find((a) => a.id === id)
      if (account === undefined) return fail('not_found')
      if (account.archivedAt === null && this.accountNameTaken(input.name, id)) {
        return fail('duplicate_account')
      }
      Object.assign(account, input)
      return ok(undefined)
    })

  setAccountArchived = (id: string, archived: boolean) =>
    this.respond((): LedgerResult<void> => {
      const account = this.accounts.find((a) => a.id === id)
      if (account === undefined) return fail('not_found')
      if (!archived && this.accountNameTaken(account.name, id)) return fail('duplicate_account')
      account.archivedAt = archived ? new Date().toISOString() : null
      return ok(undefined)
    })

  deleteAccount = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.accounts.some((a) => a.id === id)) return fail('not_found')
      if (this.transactions.some((t) => t.accountId === id)) return fail('account_has_transactions')
      this.accounts = this.accounts.filter((a) => a.id !== id)
      return ok(undefined)
    })

  listCategories = () => this.respond(() => ok([...this.categories]))

  createCategory = (input: CategoryInput) =>
    this.respond((): LedgerResult<Category> => {
      if (this.categoryNameTaken(input.name, input.kind)) return fail('duplicate_category')
      const error = this.treeError(input)
      if (error !== null) return fail(error)
      const category: Category = { id: crypto.randomUUID(), ...input, archivedAt: null }
      this.categories.push(category)
      return ok(category)
    })

  updateCategory = (id: string, input: Pick<CategoryInput, 'name' | 'parentId'>) =>
    this.respond((): LedgerResult<void> => {
      const category = this.categories.find((c) => c.id === id)
      if (category === undefined) return fail('not_found')
      if (this.categoryNameTaken(input.name, category.kind, id)) return fail('duplicate_category')
      const error = this.treeError({ id, kind: category.kind, parentId: input.parentId })
      if (error !== null) return fail(error)
      Object.assign(category, input)
      return ok(undefined)
    })

  setCategoryArchived = (id: string, archived: boolean) =>
    this.respond((): LedgerResult<void> => {
      const category = this.categories.find((c) => c.id === id)
      if (category === undefined) return fail('not_found')
      if (!archived && this.categoryNameTaken(category.name, category.kind, id)) {
        return fail('duplicate_category')
      }
      category.archivedAt = archived ? new Date().toISOString() : null
      return ok(undefined)
    })

  listMonthTransactions = (month: YearMonth) =>
    this.respond(() => {
      const { first, nextFirst } = monthRange(month)
      return ok(
        this.sorted(
          this.transactions.filter((t) => t.occurredOn >= first && t.occurredOn < nextFirst),
        ),
      )
    })

  listRecentTransactions = (limit: number) =>
    this.respond(() => ok(this.sorted(this.transactions).slice(0, limit)))

  getTransaction = (id: string) =>
    this.respond((): LedgerResult<Transaction> => {
      const found = this.transactions.find((t) => t.id === id)
      return found === undefined ? fail('not_found') : ok({ ...found })
    })

  listAllAmounts = () =>
    this.respond(() =>
      ok(this.transactions.map((t) => ({ accountId: t.accountId, amountCents: t.amountCents }))),
    )

  private checkInput(input: TransactionInput): LedgerErrorCode | null {
    if (!transactionInputSchema.safeParse(input).success) return 'invalid_input'
    if (!this.accounts.some((a) => a.id === input.accountId)) return 'not_found'
    if (input.categoryId !== null && !this.categories.some((c) => c.id === input.categoryId)) {
      return 'not_found'
    }
    return null
  }

  createTransaction = (input: TransactionInput) =>
    this.respond((): LedgerResult<Transaction> => {
      const error = this.checkInput(input)
      return error === null ? ok(this.addTransaction(input)) : fail(error)
    })

  updateTransaction = (id: string, input: TransactionInput) =>
    this.respond((): LedgerResult<void> => {
      const transaction = this.transactions.find((t) => t.id === id)
      if (transaction === undefined) return fail('not_found')
      const error = this.checkInput(input)
      if (error !== null) return fail(error)
      Object.assign(transaction, input)
      return ok(undefined)
    })

  deleteTransaction = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.transactions.some((t) => t.id === id)) return fail('not_found')
      this.transactions = this.transactions.filter((t) => t.id !== id)
      return ok(undefined)
    })
}
