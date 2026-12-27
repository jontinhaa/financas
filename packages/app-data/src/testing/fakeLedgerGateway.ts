/**
 * Adaptador falso da porta LedgerGateway, em memória, para os testes de tela.
 *
 * Imita as regras do banco que a interface precisa tratar: nome único entre as
 * contas ativas, conta com lançamentos não é excluída, árvore de categorias de
 * um nível do mesmo tipo, a validação de entrada do core e, da importação, o
 * hash único, a fila de revisão, o aprendizado das regras e o limite de tags.
 * Do cartão (ADR 0015): dias obrigatórios só em conta cartão, parcelas de 2 a
 * 48 só em cartão, transferência com duas pernas que somam zero, e excluir uma
 * perna exclui a outra. Do painel (ADR 0016): reembolso só de gasto comum e
 * sem passar do valor dele, quitação só por entrada comum que cubra o valor,
 * teto só em categoria de gasto. Dos vigias (ADR 0009): aviso só nasce pelo
 * teste (addAlert), como no banco só nasce pelo servidor.
 */
import type { BillBook } from '../bills/domain/types.ts'
import type { InvoiceAnswer, InvoiceLeftovers } from '../review/leftovers.ts'
import {
  MAX_CARD_INSTALLMENTS,
  MIN_CARD_INSTALLMENTS,
  BUILTIN_MONITOR_KEYS,
  monthRange,
  transactionInputSchema,
  type AiTask,
  type BudgetRow,
  type Cents,
  type ImportFormat,
  type InsightRow,
  type LocalDate,
  type MonitorKey,
  type Bill,
  type BillPayment,
  type PlanSnapshot,
  type StoredSeries,
  type WishStatus,
  type YearMonth,
} from '@financas/core'

import {
  NO_PLAN_SETTINGS,
  type PlanBook,
  type PlanDeposit,
  type PlanFields,
  type PlanSaved,
  type PlanWish,
  type StoredPlanSettings,
} from '../plans/domain/types.ts'
import type { AiConsentKind, CreateKind, LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { fail, ok, type LedgerErrorCode, type LedgerResult } from '../ledger/domain/errors.ts'
import type {
  Account,
  AccountInput,
  AlertRecord,
  Category,
  CategoryInput,
  CategoryRule,
  Goal,
  GoalAllocation,
  ImportOutcome,
  ImportRecord,
  ImportRowInput,
  InstallmentPurchaseInput,
  MonitorChannel,
  MonitorSetting,
  MonthFocus,
  PixProfile,
  Reimbursement,
  ReimbursementInput,
  ReimbursementSettlement,
  ReviewConfirmation,
  RuleLesson,
  SeriesDecisionInput,
  Tag,
  TelegramLinkStatus,
  Transaction,
  TransactionInput,
  TransferInput,
  Wish,
  WishInput,
} from '../ledger/domain/types.ts'

const DEFAULT_CATEGORIES: [string, Category['kind']][] = [
  ['Mercado', 'expense'],
  ['Alimentação', 'expense'],
  ['Transporte', 'expense'],
  ['Salário', 'income'],
  ['Freela', 'income'],
]

/** "Hoje" das decisões da geladeira no falso (o banco usa a data de Belém). */
const FAKE_TODAY = '2026-12-10'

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
  imports: ImportRecord[] = []
  rules: CategoryRule[] = []
  tags: Tag[] = []
  budgets: BudgetRow[] = []
  reimbursements: Reimbursement[] = []
  wishes: Wish[] = []
  seriesDecisions: StoredSeries[] = []
  pix: PixProfile | null = null
  goals: Goal[] = []
  goalAllocations: GoalAllocation[] = []
  focuses: MonthFocus[] = []
  billBook: BillBook = { available: true, bills: [], payments: [] }
  planBook: PlanBook = {
    available: true,
    plans: [],
    deposits: [],
    allocations: [],
    settings: NO_PLAN_SETTINGS,
  }
  /** Quantas vezes o lote de tetos foi gravado (tudo ou nada). */
  budgetBatches = 0
  alerts: AlertRecord[] = []
  dismissedAlerts: string[] = []
  monitors: MonitorSetting[] = BUILTIN_MONITOR_KEYS.map((monitorKey) => ({
    id: crypto.randomUUID(),
    monitorKey,
    enabled: true,
    channel: 'telegram',
  }))
  telegram: TelegramLinkStatus = { state: 'unlinked' }
  /** Quantos links de vínculo foram gerados (cada um invalida o anterior). */
  telegramTokens = 0
  /** Hash de importação de cada lançamento importado (o banco guarda na linha). */
  private hashes = new Map<string, string>()
  /** A próxima chamada (qualquer uma) falha com este código. */
  failNext: LedgerErrorCode | null = null
  /** Sem internet: toda chamada falha até voltar a false. */
  offline = false
  /** A próxima chamada grava, mas a resposta se perde no caminho. */
  loseNextReply = false
  private clock = 0

  private respond<T>(run: () => LedgerResult<T>): Promise<LedgerResult<T>> {
    if (this.offline) return Promise.resolve(fail('network'))
    if (this.loseNextReply) {
      this.loseNextReply = false
      run()
      return Promise.resolve(fail('network'))
    }
    if (this.failNext !== null) {
      const error = this.failNext
      this.failNext = null
      return Promise.resolve(fail(error))
    }
    return Promise.resolve(run())
  }

  /** Conta pronta para os testes. Cartão sem dias informados fecha dia 3 e vence dia 10. */
  addAccount(input: Partial<AccountInput> & { archived?: boolean } = {}): Account {
    const kind = input.kind ?? 'checking'
    const account: Account = {
      id: crypto.randomUUID(),
      name: input.name ?? 'Inter',
      kind,
      openingBalanceCents: input.openingBalanceCents ?? 0,
      archivedAt: input.archived === true ? '2026-12-01T12:00:00Z' : null,
      card:
        kind === 'credit_card'
          ? (input.card ?? { closingDay: 3, dueDay: 10, limitCents: null })
          : null,
    }
    this.accounts.push(account)
    return account
  }

  addTransaction(
    input: Omit<TransactionInput, 'categoryId'> &
      Partial<
        Pick<
          Transaction,
          | 'categoryId'
          | 'source'
          | 'status'
          | 'importId'
          | 'bankDescription'
          | 'tagIds'
          | 'transferId'
          | 'installment'
        >
      >,
  ): Transaction {
    const transaction: Transaction = {
      id: crypto.randomUUID(),
      categoryId: null,
      source: 'manual',
      status: 'confirmed',
      importId: null,
      bankDescription: null,
      tagIds: [],
      transferId: null,
      installment: null,
      ...input,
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

  /** Mesmo check do banco: dias só (e sempre) em conta cartão, e diferentes. */
  private cardError(input: AccountInput): LedgerErrorCode | null {
    if ((input.kind === 'credit_card') !== (input.card !== null)) return 'invalid_input'
    if (input.card !== null && input.card.closingDay === input.card.dueDay) return 'invalid_input'
    return null
  }

  createAccount = (input: AccountInput) =>
    this.respond((): LedgerResult<Account> => {
      if (this.accountNameTaken(input.name)) return fail('duplicate_account')
      const error = this.cardError(input)
      return error === null ? ok(this.addAccount(input)) : fail(error)
    })

  updateAccount = (id: string, input: AccountInput) =>
    this.respond((): LedgerResult<void> => {
      const account = this.accounts.find((a) => a.id === id)
      if (account === undefined) return fail('not_found')
      if (account.archivedAt === null && this.accountNameTaken(input.name, id)) {
        return fail('duplicate_account')
      }
      const error = this.cardError(input)
      if (error !== null) return fail(error)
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

  listRecentTransactions = (limit: number, until: LocalDate) =>
    this.respond(() =>
      ok(this.sorted(this.transactions.filter((t) => t.occurredOn <= until)).slice(0, limit)),
    )

  getTransaction = (id: string) =>
    this.respond((): LedgerResult<Transaction> => {
      const found = this.transactions.find((t) => t.id === id)
      return found === undefined ? fail('not_found') : ok({ ...found })
    })

  listAllAmounts = (until: LocalDate) =>
    this.respond(() =>
      ok(
        this.transactions
          .filter((t) => t.occurredOn <= until)
          .map((t) => ({ accountId: t.accountId, amountCents: t.amountCents })),
      ),
    )

  private checkInput(input: TransactionInput): LedgerErrorCode | null {
    if (!transactionInputSchema.safeParse(input).success) return 'invalid_input'
    if (!this.accounts.some((a) => a.id === input.accountId)) return 'not_found'
    if (input.categoryId !== null && !this.categories.some((c) => c.id === input.categoryId)) {
      return 'not_found'
    }
    return null
  }

  createTransaction = (input: TransactionInput, key?: string) =>
    this.respond((): LedgerResult<Transaction> => {
      const saved = this.transactions.find(
        (t) => key !== undefined && this.hashes.get(t.id) === `app:${key}`,
      )
      if (saved !== undefined) return ok({ ...saved })
      const error = this.checkInput(input)
      if (error !== null) return fail(error)
      const created = this.addTransaction(input)
      if (key !== undefined) this.hashes.set(created.id, `app:${key}`)
      return ok({ ...created })
    })

  getLedgerMark = () => this.respond(() => ok(JSON.stringify(this.transactions)))

  listCreated = (keys: readonly string[]) =>
    this.respond(() =>
      ok(
        keys.flatMap((key) =>
          this.transactions
            .filter((t) => this.hashes.get(t.id) === `app:${key}`)
            .map((t) => ({ key, id: t.id })),
        ),
      ),
    )

  cancelCreate = (kind: CreateKind, key: string) =>
    this.respond((): LedgerResult<void> => {
      const made = (t: Transaction) =>
        kind === 'transaction'
          ? this.hashes.get(t.id) === `app:${key}`
          : (kind === 'transfer' ? t.transferId : t.installment?.groupId) === key
      this.removeTransactions(new Set(this.transactions.filter(made).map((t) => t.id)))
      return ok(undefined)
    })

  updateTransaction = (id: string, input: TransactionInput) =>
    this.respond((): LedgerResult<void> => {
      const transaction = this.transactions.find((t) => t.id === id)
      if (transaction === undefined) return fail('not_found')
      const error = this.checkInput(input)
      if (error !== null) return fail(error)
      if (transaction.transferId !== null) {
        if (input.categoryId !== null) return fail('invalid_input')
        if (
          input.amountCents !== transaction.amountCents ||
          input.accountId !== transaction.accountId
        ) {
          return fail('transfer_unbalanced')
        }
      }
      Object.assign(transaction, input)
      return ok(undefined)
    })

  deleteTransaction = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.transactions.some((t) => t.id === id)) return fail('not_found')
      this.removeTransactions(new Set([id]))
      return ok(undefined)
    })

  listAccountTransactions = (accountIds: readonly string[]) =>
    this.respond(() =>
      ok(this.sorted(this.transactions.filter((t) => accountIds.includes(t.accountId)))),
    )

  createInstallmentPurchase = (input: InstallmentPurchaseInput, key?: string) =>
    this.respond((): LedgerResult<string> => {
      if (key !== undefined && this.transactions.some((t) => t.installment?.groupId === key)) {
        return ok(key)
      }
      const count = input.parcels.length
      if (
        count < MIN_CARD_INSTALLMENTS ||
        count > MAX_CARD_INSTALLMENTS ||
        input.parcels.some((p) => p.amountCents >= 0)
      ) {
        return fail('invalid_input')
      }
      const account = this.accounts.find((a) => a.id === input.accountId)
      if (account?.archivedAt !== null || account.kind !== 'credit_card') return fail('not_found')
      const groupId = key ?? crypto.randomUUID()
      input.parcels.forEach((p, index) => {
        this.addTransaction({
          accountId: input.accountId,
          categoryId: input.categoryId,
          description: input.description,
          amountCents: p.amountCents,
          occurredOn: p.occurredOn,
          installment: { groupId, number: index + 1, count },
        })
      })
      return ok(groupId)
    })

  deleteInstallmentGroup = (groupId: string) =>
    this.respond((): LedgerResult<void> => {
      const ids = this.transactions
        .filter((t) => t.installment?.groupId === groupId)
        .map((t) => t.id)
      if (ids.length === 0) return fail('not_found')
      this.removeTransactions(new Set(ids))
      return ok(undefined)
    })

  createTransfer = (input: TransferInput, key?: string) =>
    this.respond((): LedgerResult<string> => {
      if (key !== undefined && this.transactions.some((t) => t.transferId === key)) return ok(key)
      if (input.fromAccountId === input.toAccountId || input.amountCents <= 0) {
        return fail('invalid_input')
      }
      const active = (id: string) => this.accounts.some((a) => a.id === id && a.archivedAt === null)
      if (!active(input.fromAccountId) || !active(input.toAccountId)) return fail('not_found')
      const transferId = key ?? crypto.randomUUID()
      for (const [accountId, amountCents] of [
        [input.fromAccountId, -input.amountCents],
        [input.toAccountId, input.amountCents],
      ] as const) {
        this.addTransaction({
          accountId,
          amountCents,
          occurredOn: input.occurredOn,
          description: input.description,
          transferId,
        })
      }
      return ok(transferId)
    })

  /** Tag pronta para os testes. */
  addTag(name: string): Tag {
    const tag = { id: crypto.randomUUID(), name }
    this.tags.push(tag)
    return tag
  }

  /** Como o trigger do banco: a perna de transferência que ficou sozinha sai junto. */
  private removeTransactions(ids: ReadonlySet<string>) {
    this.transactions = this.transactions.filter((t) => !ids.has(t.id))
    // Como o FK do banco: o gasto leva os reembolsos; a quitação apagada reabre.
    this.reimbursements = this.reimbursements.filter((r) => !ids.has(r.expenseTransactionId))
    for (const r of this.reimbursements) {
      if (r.settledTransactionId !== null && ids.has(r.settledTransactionId)) {
        r.settledTransactionId = null
        r.settledOn = null
      }
    }
    for (const id of ids) this.hashes.delete(id)
    const legs = new Map<string, string[]>()
    for (const t of this.transactions) {
      if (t.transferId !== null) legs.set(t.transferId, [...(legs.get(t.transferId) ?? []), t.id])
    }
    const lone = [...legs.values()].filter((ids) => ids.length === 1).flat()
    if (lone.length > 0) this.removeTransactions(new Set(lone))
  }

  importTransactions = (accountId: string, format: ImportFormat, rows: readonly ImportRowInput[]) =>
    this.respond((): LedgerResult<ImportOutcome> => {
      const account = this.accounts.find((a) => a.id === accountId && a.archivedAt === null)
      if (account === undefined) return fail('not_found')
      if (account.kind === 'credit_card' && format !== 'ofx' && format !== 'csv')
        return fail('credit_card_import')
      const known = new Set(this.hashes.values())
      const importId = crypto.randomUUID()
      const fresh = rows.filter((r) => {
        if (known.has(r.importHash)) return false
        known.add(r.importHash)
        return true
      })
      for (const r of fresh) {
        const t = this.addTransaction({
          accountId,
          categoryId: r.categoryId,
          amountCents: r.amountCents,
          occurredOn: r.occurredOn,
          description: r.description,
          source: 'import',
          status: 'pending_review',
          importId,
          bankDescription: r.description,
        })
        this.hashes.set(t.id, r.importHash)
      }
      if (fresh.length > 0) {
        const dates = fresh.map((r) => r.occurredOn).sort()
        this.imports.unshift({
          id: importId,
          accountId,
          format,
          firstDate: dates[0] ?? '',
          lastDate: dates.at(-1) ?? '',
          rowsTotal: rows.length,
          rowsInserted: fresh.length,
          createdAt: new Date().toISOString(),
        })
      }
      return ok({
        importId: fresh.length > 0 ? importId : null,
        inserted: fresh.length,
        existing: rows.length - fresh.length,
      })
    })

  listImports = () => this.respond(() => ok(this.imports.slice(0, 20)))

  deleteImport = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.imports.some((i) => i.id === id)) return fail('not_found')
      this.imports = this.imports.filter((i) => i.id !== id)
      this.removeTransactions(
        new Set(this.transactions.filter((t) => t.importId === id).map((t) => t.id)),
      )
      return ok(undefined)
    })

  listPendingReview = () =>
    this.respond(() =>
      ok(this.sorted(this.transactions.filter((t) => t.status === 'pending_review'))),
    )

  countPendingReview = () =>
    this.respond(() => ok(this.transactions.filter((t) => t.status === 'pending_review').length))

  listManualTransactions = (accountIds: readonly string[], from: LocalDate, to: LocalDate) =>
    this.respond(() =>
      ok(
        this.sorted(
          this.transactions.filter(
            (t) =>
              t.source !== 'import' &&
              accountIds.includes(t.accountId) &&
              t.occurredOn >= from &&
              t.occurredOn <= to,
          ),
        ),
      ),
    )

  private learn(lessons: readonly RuleLesson[]) {
    for (const { pattern, categoryId } of lessons) {
      const rule = this.rules.find((r) => r.pattern === pattern)
      const updatedAt = new Date(Date.UTC(2026, 11, 1) + this.clock++ * 1000).toISOString()
      if (rule === undefined) {
        this.rules.push({ id: crypto.randomUUID(), pattern, categoryId, hits: 1, updatedAt })
      } else {
        rule.hits = rule.categoryId === categoryId ? rule.hits + 1 : 1
        rule.categoryId = categoryId
        rule.updatedAt = updatedAt
      }
    }
  }

  confirmReview = (items: readonly ReviewConfirmation[]) =>
    this.respond((): LedgerResult<number> => {
      const lessons: RuleLesson[] = []
      let confirmed = 0
      for (const item of items) {
        const t = this.transactions.find((x) => x.id === item.id)
        if (t?.status !== 'pending_review') continue
        t.categoryId = item.categoryId
        t.status = 'confirmed'
        confirmed += 1
        if (item.pattern !== null && item.categoryId !== null) {
          lessons.push({ pattern: item.pattern, categoryId: item.categoryId })
        }
      }
      this.learn(lessons)
      return ok(confirmed)
    })

  leftovers: InvoiceLeftovers = { lines: [], unread: [] }

  getInvoiceLeftovers = () => this.respond(() => ok(structuredClone(this.leftovers)))

  settleInvoiceLine = (
    { msg, order }: { msg: string; order: number },
    answer: InvoiceAnswer,
    twinId?: string,
  ) =>
    this.respond((): LedgerResult<void> => {
      const line = this.leftovers.lines.find((l) => l.msg === msg && l.order === order)
      if (line === undefined) return ok(undefined)
      if (answer === 'same' && !this.transactions.some((t) => t.id === twinId)) {
        return fail('not_found')
      }
      this.leftovers.lines = this.leftovers.lines.filter((l) => l !== line)
      if (answer === 'post') {
        this.addTransaction({
          accountId: this.accounts.find((a) => a.kind === 'credit_card')?.id ?? '',
          amountCents: line.amountCents,
          occurredOn: line.occurredOn ?? '2026-12-01',
          description: line.description,
          source: 'import',
          // Como no banco: o que ela não sabe o que é passa por Conferir.
          status: line.twin === null ? 'pending_review' : 'confirmed',
        })
      }
      return ok(undefined)
    })

  checkInvoice = (msg: string) =>
    this.respond((): LedgerResult<void> => {
      this.leftovers.unread = this.leftovers.unread.filter((u) => u.msg !== msg)
      return ok(undefined)
    })

  mergeDuplicate = (importedId: string, manualId: string, categoryId: string | null) =>
    this.respond((): LedgerResult<boolean> => {
      const imported = this.transactions.find((t) => t.id === importedId)
      const manual = this.transactions.find((t) => t.id === manualId)
      if (
        imported === undefined ||
        manual === undefined ||
        imported.source !== 'import' ||
        imported.status !== 'pending_review' ||
        manual.source === 'import' ||
        imported.accountId !== manual.accountId ||
        imported.amountCents !== manual.amountCents
      ) {
        return fail('merge_mismatch')
      }
      // A conta paga por ele continua paga.
      for (const p of this.billBook.payments) {
        if (p.transactionId === manualId) p.transactionId = importedId
      }
      imported.tagIds = [...new Set([...imported.tagIds, ...manual.tagIds])]
      // Perna de transferência: o importado assume o lugar dela, sem categoria.
      if (manual.transferId !== null) {
        imported.transferId = manual.transferId
        imported.categoryId = null
        imported.status = 'confirmed'
        this.transactions = this.transactions.filter((t) => t.id !== manualId)
        return ok(true)
      }
      imported.installment = manual.installment
      const category = categoryId ?? manual.categoryId
      if (category !== null) {
        imported.categoryId = category
        imported.status = 'confirmed'
      }
      this.removeTransactions(new Set([manualId]))
      return ok(category !== null)
    })

  pairAsTransfer = (firstId: string, secondId: string) =>
    this.respond((): LedgerResult<string> => {
      const legs = this.transactions.filter(
        (t) =>
          (t.id === firstId || t.id === secondId) &&
          t.transferId === null &&
          t.installment === null,
      )
      const [a, b] = legs
      if (a === undefined || b === undefined) return fail('not_found')
      if (a.accountId === b.accountId || a.amountCents + b.amountCents !== 0) {
        return fail('transfer_unbalanced')
      }
      const transferId = crypto.randomUUID()
      this.transactions = this.transactions.map((t) =>
        legs.includes(t) ? { ...t, transferId, categoryId: null, status: 'confirmed' } : t,
      )
      return ok(transferId)
    })

  markCardPayment = (importedId: string, fromAccountId: string) =>
    this.respond((): LedgerResult<string> => {
      const imported = this.transactions.find((t) => t.id === importedId)
      const card = this.accounts.find((a) => a.id === imported?.accountId)
      if (
        imported === undefined ||
        card?.kind !== 'credit_card' ||
        imported.source !== 'import' ||
        imported.status !== 'pending_review' ||
        imported.amountCents <= 0 ||
        imported.transferId !== null ||
        imported.installment !== null
      ) {
        return fail('card_payment_mismatch')
      }
      const from = this.accounts.find((a) => a.id === fromAccountId)
      if (from?.archivedAt !== null || from.id === card.id) {
        return fail('not_found')
      }
      const transferId = crypto.randomUUID()
      this.transactions.push({
        ...imported,
        id: crypto.randomUUID(),
        accountId: from.id,
        amountCents: -imported.amountCents,
        source: 'manual',
        importId: null,
        bankDescription: null,
        tagIds: [],
        transferId,
        categoryId: null,
        status: 'confirmed',
      })
      imported.transferId = transferId
      imported.categoryId = null
      imported.status = 'confirmed'
      return ok(transferId)
    })

  listRules = () =>
    this.respond(() =>
      ok(this.rules.map((r) => ({ ...r })).sort((a, b) => a.pattern.localeCompare(b.pattern))),
    )

  learnRules = (lessons: readonly RuleLesson[]) =>
    this.respond((): LedgerResult<void> => {
      this.learn(lessons)
      return ok(undefined)
    })

  updateRule = (id: string, categoryId: string) =>
    this.respond((): LedgerResult<void> => {
      const rule = this.rules.find((r) => r.id === id)
      if (rule === undefined) return fail('not_found')
      rule.categoryId = categoryId
      return ok(undefined)
    })

  deleteRule = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.rules.some((r) => r.id === id)) return fail('not_found')
      this.rules = this.rules.filter((r) => r.id !== id)
      return ok(undefined)
    })

  listTags = () =>
    this.respond(() => ok([...this.tags].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))))

  createTag = (name: string) =>
    this.respond((): LedgerResult<Tag> => {
      const clean = name.trim()
      if (clean === '' || clean.length > 30) return fail('invalid_input')
      if (this.tags.some((t) => sameName(t.name, clean))) return fail('duplicate_tag')
      return ok({ ...this.addTag(clean) })
    })

  deleteTag = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.tags.some((t) => t.id === id)) return fail('not_found')
      this.tags = this.tags.filter((t) => t.id !== id)
      for (const t of this.transactions) t.tagIds = t.tagIds.filter((tagId) => tagId !== id)
      return ok(undefined)
    })

  setTransactionTags = (transactionId: string, tagIds: readonly string[]) =>
    this.respond((): LedgerResult<void> => {
      if (tagIds.length > 10) return fail('too_many_tags')
      const transaction = this.transactions.find((t) => t.id === transactionId)
      if (transaction === undefined) return fail('not_found')
      if (tagIds.some((id) => !this.tags.some((t) => t.id === id))) return fail('not_found')
      transaction.tagIds = [...new Set(tagIds)]
      return ok(undefined)
    })

  listTransactionsBetween = (first: LocalDate, until: LocalDate) =>
    this.respond(() =>
      ok(
        this.sorted(this.transactions.filter((t) => t.occurredOn >= first && t.occurredOn < until)),
      ),
    )

  listTransactionsByIds = (ids: readonly string[]) =>
    this.respond(() => ok(this.transactions.filter((t) => ids.includes(t.id))))

  firstTransactionDate = () =>
    this.respond(() => ok(this.transactions.map((t) => t.occurredOn).sort()[0] ?? null))

  listInsightRows = () =>
    this.respond(() =>
      ok(
        [...this.transactions]
          .sort(
            (a, b) =>
              (a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 : 0) ||
              (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
          )
          .map((t): InsightRow => ({
            id: t.id,
            accountId: t.accountId,
            categoryId: t.categoryId,
            amountCents: t.amountCents,
            occurredOn: t.occurredOn,
            transferId: t.transferId,
            description: t.description,
            bankDescription: t.bankDescription,
            tagIds: [...t.tagIds],
            status: t.status,
            installmentGroupId: t.installment?.groupId ?? null,
            installmentNumber: t.installment?.number ?? null,
            installmentCount: t.installment?.count ?? null,
          })),
      ),
    )

  listBudgets = () => this.respond(() => ok(this.budgets.map((b) => ({ ...b }))))

  setBudget = (categoryId: string, month: YearMonth, plannedCents: Cents) =>
    this.respond((): LedgerResult<void> => {
      const category = this.categories.find((c) => c.id === categoryId)
      if (category?.kind !== 'expense') return fail('not_found')
      if (!Number.isSafeInteger(plannedCents) || plannedCents < 0) return fail('invalid_input')
      const found = this.budgets.find((b) => b.categoryId === categoryId && b.month === month)
      if (found === undefined) this.budgets.push({ categoryId, month, plannedCents })
      else found.plannedCents = plannedCents
      return ok(undefined)
    })

  /** Reembolso pronto para os testes, sem passar pelas conferências. */
  addReimbursement(input: ReimbursementInput & Partial<Reimbursement>): Reimbursement {
    const reimbursement: Reimbursement = {
      id: crypto.randomUUID(),
      settledOn: null,
      settledTransactionId: null,
      createdAt: new Date(Date.UTC(2026, 11, 1) + this.clock++ * 1000).toISOString(),
      ...input,
    }
    this.reimbursements.push(reimbursement)
    return reimbursement
  }

  private owedOn(transactionId: string, field: 'expenseTransactionId' | 'settledTransactionId') {
    return this.reimbursements
      .filter((r) => r[field] === transactionId)
      .reduce((total, r) => total + r.amountCents, 0)
  }

  listReimbursements = () =>
    this.respond(() =>
      ok(
        [...this.reimbursements]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => ({ ...r })),
      ),
    )

  createReimbursement = (input: ReimbursementInput) =>
    this.respond((): LedgerResult<Reimbursement> => {
      const name = input.debtorName.trim()
      if (name.length === 0 || name.length > 60 || input.amountCents <= 0) {
        return fail('invalid_input')
      }
      const expense = this.transactions.find((t) => t.id === input.expenseTransactionId)
      if (expense === undefined) return fail('not_found')
      if (
        expense.transferId !== null ||
        expense.amountCents >= 0 ||
        this.owedOn(expense.id, 'expenseTransactionId') + input.amountCents > -expense.amountCents
      ) {
        return fail('reimbursement_over_expense')
      }
      return ok({ ...this.addReimbursement({ ...input, debtorName: input.debtorName }) })
    })

  settleReimbursement = (id: string, settlement: ReimbursementSettlement) =>
    this.respond((): LedgerResult<void> => {
      const reimbursement = this.reimbursements.find((r) => r.id === id)
      if (reimbursement === undefined) return fail('not_found')
      if ('on' in settlement) {
        reimbursement.settledTransactionId = null
        reimbursement.settledOn = settlement.on
        return ok(undefined)
      }
      const income = this.transactions.find((t) => t.id === settlement.transactionId)
      if (income === undefined) return fail('not_found')
      const already =
        reimbursement.settledTransactionId === income.id ? reimbursement.amountCents : 0
      if (
        income.transferId !== null ||
        income.amountCents <= 0 ||
        this.owedOn(income.id, 'settledTransactionId') - already + reimbursement.amountCents >
          income.amountCents
      ) {
        return fail('reimbursement_over_income')
      }
      reimbursement.settledTransactionId = income.id
      reimbursement.settledOn = income.occurredOn
      return ok(undefined)
    })

  receiveReimbursementPart = (
    id: string,
    expectedCents: Cents,
    receivedCents: Cents,
    settlement: ReimbursementSettlement,
  ) =>
    this.respond((): LedgerResult<void> => {
      if (receivedCents < 1 || receivedCents >= expectedCents) return fail('invalid_input')
      const open = this.reimbursements.find(
        (r) => r.id === id && r.settledOn === null && r.amountCents === expectedCents,
      )
      if (open === undefined) return fail('not_found')
      const income =
        'transactionId' in settlement
          ? this.transactions.find((t) => t.id === settlement.transactionId)
          : undefined
      if ('transactionId' in settlement) {
        if (income === undefined) return fail('not_found')
        const used = this.owedOn(income.id, 'settledTransactionId')
        if (used + receivedCents > income.amountCents) return fail('reimbursement_over_income')
      }
      open.amountCents -= receivedCents
      this.addReimbursement({
        expenseTransactionId: open.expenseTransactionId,
        debtorName: open.debtorName,
        amountCents: receivedCents,
        settledOn: 'on' in settlement ? settlement.on : (income?.occurredOn ?? null),
        settledTransactionId: income?.id ?? null,
      })
      return ok(undefined)
    })

  reopenReimbursement = (id: string) =>
    this.respond((): LedgerResult<void> => {
      const reimbursement = this.reimbursements.find((r) => r.id === id)
      if (reimbursement === undefined) return fail('not_found')
      reimbursement.settledTransactionId = null
      reimbursement.settledOn = null
      return ok(undefined)
    })

  deleteReimbursement = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.reimbursements.some((r) => r.id === id)) return fail('not_found')
      this.reimbursements = this.reimbursements.filter((r) => r.id !== id)
      return ok(undefined)
    })

  getBillBook = () => this.respond(() => ok(structuredClone(this.billBook)))

  saveBill = (bill: Bill) =>
    this.respond((): LedgerResult<void> => {
      if (!this.billBook.available) return fail('not_available')
      if (bill.name.trim() === '' || bill.amountCents <= 0) return fail('invalid_input')
      this.billBook.bills = [...this.billBook.bills.filter((b) => b.id !== bill.id), { ...bill }]
      return ok(undefined)
    })

  deleteBill = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.billBook.bills.some((b) => b.id === id)) return fail('not_found')
      this.billBook.bills = this.billBook.bills.filter((b) => b.id !== id)
      this.billBook.payments = this.billBook.payments.filter((p) => p.billId !== id)
      return ok(undefined)
    })

  saveBillPayment = (payment: BillPayment) =>
    this.respond((): LedgerResult<void> => {
      if (!this.billBook.available) return fail('not_available')
      if (!this.billBook.bills.some((b) => b.id === payment.billId)) return fail('not_found')
      this.billBook.payments = [
        ...this.billBook.payments.filter(
          (p) => p.billId !== payment.billId || p.dueOn !== payment.dueOn,
        ),
        { ...payment },
      ]
      return ok(undefined)
    })

  deleteBillPayment = (billId: string, dueOn: LocalDate) =>
    this.respond((): LedgerResult<void> => {
      this.billBook.payments = this.billBook.payments.filter(
        (p) => p.billId !== billId || p.dueOn !== dueOn,
      )
      return ok(undefined)
    })

  getPlanBook = () => this.respond(() => ok(structuredClone(this.planBook)))

  createPlan = (wish: PlanWish, fields: PlanFields) =>
    this.respond((): LedgerResult<PlanSaved> => {
      if (wish.title.trim() === '' || wish.amountCents <= 0) return fail('invalid_input')
      if (!this.wishes.some((w) => w.id === wish.id)) this.addWish({ ...wish })
      return this.keepPlanFields(wish.id, fields)
    })

  updatePlan = (wish: PlanWish, fields: PlanFields) =>
    this.respond((): LedgerResult<PlanSaved> => {
      const found = this.wishes.find((w) => w.id === wish.id)
      if (found === undefined) return fail('not_found')
      Object.assign(found, wish)
      return this.keepPlanFields(wish.id, fields)
    })

  private keepPlanFields(wishId: string, fields: PlanFields): LedgerResult<PlanSaved> {
    if (!this.planBook.available) return ok({ details: false })
    const found = this.planBook.plans.find((p) => p.wishId === wishId)
    if (found === undefined) {
      this.planBook.plans.push({ wishId, ...structuredClone(fields), lastSnapshot: null })
    } else Object.assign(found, structuredClone(fields))
    return ok({ details: true })
  }

  addPlanDeposit = (deposit: PlanDeposit) =>
    this.respond((): LedgerResult<void> => {
      if (!this.planBook.available) return fail('not_available')
      if (deposit.amountCents === 0) return fail('invalid_input')
      if (!this.planBook.plans.some((p) => p.wishId === deposit.wishId)) return fail('not_found')
      if (!this.planBook.deposits.some((d) => d.id === deposit.id)) {
        this.planBook.deposits.push({ ...deposit })
      }
      return ok(undefined)
    })

  deletePlanDeposit = (id: string) =>
    this.respond((): LedgerResult<void> => {
      this.planBook.deposits = this.planBook.deposits.filter((d) => d.id !== id)
      return ok(undefined)
    })

  savePlanSettings = (settings: StoredPlanSettings) =>
    this.respond((): LedgerResult<void> => {
      if (!this.planBook.available) return fail('not_available')
      this.planBook.settings = { ...settings }
      return ok(undefined)
    })

  savePlanSnapshot = (wishId: string, snapshot: PlanSnapshot) =>
    this.respond((): LedgerResult<void> => {
      const found = this.planBook.plans.find((p) => p.wishId === wishId)
      if (found === undefined) return fail('not_found')
      found.lastSnapshot = snapshot
      return ok(undefined)
    })

  /** Desejo pronto para os testes, sem passar pelas conferências. */
  addWish(input: Partial<Wish> & Pick<Wish, 'title' | 'amountCents'>): Wish {
    const wish: Wish = {
      id: crypto.randomUUID(),
      installmentCount: null,
      accountId: null,
      status: 'waiting',
      remindOn: '2026-12-15',
      decidedOn: null,
      createdAt: new Date(Date.UTC(2026, 11, 1) + this.clock++ * 1000).toISOString(),
      ...input,
    }
    this.wishes.push(wish)
    return wish
  }

  listWishes = () =>
    this.respond(() =>
      ok(
        [...this.wishes]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((w) => ({ ...w })),
      ),
    )

  createWish = (input: WishInput) =>
    this.respond((): LedgerResult<Wish> => {
      const title = input.title.trim()
      if (
        title.length === 0 ||
        title.length > 80 ||
        input.amountCents <= 0 ||
        (input.installmentCount !== null &&
          (input.installmentCount < 1 || input.installmentCount > 48))
      ) {
        return fail('invalid_input')
      }
      if (input.accountId !== null && !this.accounts.some((a) => a.id === input.accountId)) {
        return fail('not_found')
      }
      return ok({ ...this.addWish({ ...input, title }) })
    })

  setWishStatus = (id: string, status: WishStatus) =>
    this.respond((): LedgerResult<void> => {
      const wish = this.wishes.find((w) => w.id === id)
      if (wish === undefined) return fail('not_found')
      // Como o trigger do banco: a data acompanha o status.
      if (status === 'waiting' || status === 'still_want') wish.decidedOn = null
      else if (wish.status !== status) wish.decidedOn = FAKE_TODAY
      wish.status = status
      return ok(undefined)
    })

  deleteWish = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.wishes.some((w) => w.id === id)) return fail('not_found')
      this.wishes = this.wishes.filter((w) => w.id !== id)
      return ok(undefined)
    })

  /** No falso, o "hash" é legível: os testes conferem que o texto não vai cru. */
  static seriesHash(seriesKey: string): string {
    return `hash:${seriesKey}`
  }

  listSeriesDecisions = () => this.respond(() => ok(this.seriesDecisions.map((s) => ({ ...s }))))

  hashSeriesKey = (seriesKey: string) =>
    this.respond(() => ok(FakeLedgerGateway.seriesHash(seriesKey)))

  createSeriesDecision = (input: SeriesDecisionInput) =>
    this.respond((): LedgerResult<void> => {
      const seriesKey = FakeLedgerGateway.seriesHash(input.seriesKey)
      if (
        this.seriesDecisions.some((s) => s.seriesKey === seriesKey && s.cadence === input.cadence)
      ) {
        return fail('unknown')
      }
      this.seriesDecisions.push({
        id: crypto.randomUUID(),
        seriesKey,
        cadence: input.cadence,
        status: input.status,
        anchorOn: input.anchorOn,
        amountCents: input.amountCents,
        transactionId: input.transactionId,
      })
      return ok(undefined)
    })

  deleteSeriesDecision = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.seriesDecisions.some((s) => s.id === id)) return fail('not_found')
      this.seriesDecisions = this.seriesDecisions.filter((s) => s.id !== id)
      return ok(undefined)
    })

  /** Aviso pronto para os testes (no app real, só o servidor cria). */
  addAlert(input: {
    monitorKey: MonitorKey
    payload: unknown
    createdAt?: string
    readAt?: string | null
  }): AlertRecord {
    this.clock += 1
    const alert: AlertRecord = {
      id: crypto.randomUUID(),
      monitorKey: input.monitorKey,
      payload: input.payload,
      createdAt: input.createdAt ?? `2026-12-08T12:00:${String(this.clock).padStart(2, '0')}Z`,
      readAt: input.readAt ?? null,
    }
    this.alerts.push(alert)
    return alert
  }

  listAlerts = (limit: number) =>
    this.respond(() =>
      ok(
        [...this.alerts]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, limit)
          .map((a) => ({ ...a })),
      ),
    )

  /**
   * O sino conta a cada tela, por fora do failNext: a falha programada é para
   * os dados da tela, não para a contagem do cabeçalho.
   */
  countUnreadAlerts = () => Promise.resolve(ok(this.alerts.filter((a) => a.readAt === null).length))

  markAlertsRead = (ids: readonly string[]) =>
    this.respond((): LedgerResult<void> => {
      for (const alert of this.alerts) {
        if (ids.includes(alert.id) && alert.readAt === null) alert.readAt = '2026-12-08T13:00:00Z'
      }
      return ok(undefined)
    })

  /** No banco a linha fica (sem conteúdo) como trava; aqui basta sair da lista. */
  dismissAlert = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.alerts.some((a) => a.id === id)) return fail('not_found')
      this.alerts = this.alerts.filter((a) => a.id !== id)
      this.dismissedAlerts.push(id)
      return ok(undefined)
    })

  listMonitors = () => this.respond(() => ok(this.monitors.map((m) => ({ ...m }))))

  setMonitorEnabled = (id: string, enabled: boolean) =>
    this.respond((): LedgerResult<void> => {
      const monitor = this.monitors.find((m) => m.id === id)
      if (monitor === undefined) return fail('not_found')
      monitor.enabled = enabled
      return ok(undefined)
    })

  setMonitorChannel = (id: string, channel: MonitorChannel) =>
    this.respond((): LedgerResult<void> => {
      const monitor = this.monitors.find((m) => m.id === id)
      if (monitor === undefined) return fail('not_found')
      monitor.channel = channel
      return ok(undefined)
    })

  getTelegramLink = () => this.respond(() => ok({ ...this.telegram }))

  setTelegramQuietHours = (start: string, end: string) =>
    this.respond((): LedgerResult<void> => {
      if (this.telegram.state !== 'linked') return fail('not_found')
      this.telegram = { ...this.telegram, quietStart: start, quietEnd: end }
      return ok(undefined)
    })

  createTelegramLinkToken = () =>
    this.respond(() => {
      this.telegramTokens += 1
      return ok(`token${String(this.telegramTokens).padStart(17, '0')}`)
    })

  unlinkTelegram = () =>
    this.respond((): LedgerResult<void> => {
      this.telegram = { state: 'unlinked' }
      return ok(undefined)
    })

  /** Consentimentos da IA, na ordem em que foram dados (vale o último). */
  aiConsents: { granted: boolean; policyVersion: string }[] = []
  /** O que a função assistant devolve, na ordem; sem resposta na fila, ai_unavailable. */
  aiReplies: LedgerResult<unknown>[] = []
  /** Cada texto mandado à IA, para conferir que só a frase saiu. */
  aiCalls: { task: AiTask; text: string }[] = []

  /** Consentimentos da transcrição de áudio do bot (fatia 13). */
  voiceConsents: { granted: boolean; policyVersion: string }[] = []

  private consentsOf(kind: AiConsentKind) {
    return kind === 'voice_transcription' ? this.voiceConsents : this.aiConsents
  }

  getAiEnabled = (kind: AiConsentKind = 'ai_processing') =>
    this.respond(() => ok(this.consentsOf(kind).at(-1)?.granted === true))

  setAiEnabled = (enabled: boolean, policyVersion: string, kind: AiConsentKind = 'ai_processing') =>
    this.respond((): LedgerResult<void> => {
      this.consentsOf(kind).push({ granted: enabled, policyVersion })
      return ok(undefined)
    })

  interpretWithAi = (task: AiTask, text: string) =>
    this.respond((): LedgerResult<unknown> => {
      this.aiCalls.push({ task, text })
      if (this.aiConsents.at(-1)?.granted !== true) return fail('ai_off')
      return this.aiReplies.shift() ?? fail('ai_unavailable')
    })

  getPixProfile = () => this.respond(() => ok(this.pix === null ? null : { ...this.pix }))

  setPixProfile = (profile: PixProfile | null) =>
    this.respond((): LedgerResult<void> => {
      this.pix = profile === null ? null : { ...profile }
      return ok(undefined)
    })

  listGoals = () => this.respond(() => ok(this.goals.map((g) => ({ ...g }))))

  createGoal = (name: string) =>
    this.respond((): LedgerResult<Goal> => {
      const trimmed = name.trim()
      if (trimmed.length === 0 || trimmed.length > 40) return fail('invalid_input')
      const goal: Goal = {
        id: crypto.randomUUID(),
        name: trimmed,
        targetCents: null,
        archived: false,
      }
      this.goals.push(goal)
      return ok({ ...goal })
    })

  updateGoal = (id: string, change: Partial<Pick<Goal, 'name' | 'targetCents' | 'archived'>>) =>
    this.respond((): LedgerResult<void> => {
      const goal = this.goals.find((g) => g.id === id)
      if (goal === undefined) return fail('not_found')
      if (change.name?.trim() === '' || change.targetCents === 0) return fail('invalid_input')
      Object.assign(goal, change)
      return ok(undefined)
    })

  listGoalAllocations = () => this.respond(() => ok(this.goalAllocations.map((a) => ({ ...a }))))

  getGoalAllocation = (month: YearMonth) =>
    this.respond(() => {
      const found = this.goalAllocations.find((a) => a.month === month)
      return ok(found === undefined ? null : { ...found })
    })

  setMonthGoal = (goalId: string, month: YearMonth, amountCents: Cents) =>
    this.respond((): LedgerResult<void> => {
      if (!this.goals.some((g) => g.id === goalId && !g.archived)) return fail('not_found')
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return fail('invalid_input')
      const found = this.goalAllocations.find((a) => a.month === month)
      if (found === undefined) {
        this.goalAllocations.push({ id: crypto.randomUUID(), goalId, month, amountCents })
      } else {
        found.goalId = goalId
        found.amountCents = amountCents
      }
      return ok(undefined)
    })

  deleteGoalAllocation = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.goalAllocations.some((a) => a.id === id)) return fail('not_found')
      this.goalAllocations = this.goalAllocations.filter((a) => a.id !== id)
      return ok(undefined)
    })

  setBudgets = (month: YearMonth, items: readonly { categoryId: string; plannedCents: Cents }[]) =>
    this.respond((): LedgerResult<void> => {
      if (items.length === 0 || items.length > 50) return fail('invalid_input')
      // Tudo ou nada, como a transação do banco.
      for (const item of items) {
        const category = this.categories.find((c) => c.id === item.categoryId)
        if (category?.kind !== 'expense') return fail('not_found')
        if (!Number.isSafeInteger(item.plannedCents) || item.plannedCents < 0) {
          return fail('invalid_input')
        }
      }
      for (const item of items) {
        const found = this.budgets.find(
          (b) => b.categoryId === item.categoryId && b.month === month,
        )
        if (found === undefined) this.budgets.push({ ...item, month })
        else found.plannedCents = item.plannedCents
      }
      this.budgetBatches += 1
      return ok(undefined)
    })

  getMonthFocus = (month: YearMonth) =>
    this.respond(() => {
      const found = this.focuses.find((f) => f.month === month)
      return ok(found === undefined ? null : { ...found })
    })

  setMonthFocus = (month: YearMonth, categoryId: string, maxCount: number) =>
    this.respond((): LedgerResult<void> => {
      const category = this.categories.find((c) => c.id === categoryId)
      if (category?.kind !== 'expense') return fail('not_found')
      if (!Number.isInteger(maxCount) || maxCount < 1 || maxCount > 31) return fail('invalid_input')
      const found = this.focuses.find((f) => f.month === month)
      if (found === undefined) {
        this.focuses.push({ id: crypto.randomUUID(), month, categoryId, maxCount })
      } else {
        found.categoryId = categoryId
        found.maxCount = maxCount
      }
      return ok(undefined)
    })

  deleteMonthFocus = (id: string) =>
    this.respond((): LedgerResult<void> => {
      if (!this.focuses.some((f) => f.id === id)) return fail('not_found')
      this.focuses = this.focuses.filter((f) => f.id !== id)
      return ok(undefined)
    })
}
