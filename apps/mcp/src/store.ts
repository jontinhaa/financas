/**
 * Porta dos dados que o MCP usa (portas e adaptadores, como no app).
 *
 * As ferramentas só conhecem esta interface. O adaptador real é
 * supabaseStore.ts, que fala com o Supabase com a sessão da própria pessoa:
 * quem filtra é a RLS, então nenhum método recebe user_id. Nos testes entra
 * um falso em memória (testing.ts).
 */
import type {
  AccountKind,
  BudgetRow,
  CategoryRule,
  Cents,
  LocalDate,
  ReimbursementLink,
  TransactionInput,
  TransactionKind,
} from '@financas/core'

export interface StoreAccount {
  id: string
  name: string
  kind: AccountKind
  openingBalanceCents: Cents
  archivedAt: string | null
}

export interface StoreCategory {
  id: string
  name: string
  kind: TransactionKind
  parentId: string | null
  archivedAt: string | null
}

export interface StoreTransaction {
  id: string
  accountId: string
  categoryId: string | null
  /** Negativo = saída, positivo = entrada. */
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  status: 'pending_review' | 'confirmed'
  createdAt: string
  importId: string | null
  bankDescription: string | null
  transferId: string | null
  installment: { number: number; count: number } | null
}

/** Erros esperados: viram texto em pt-BR nas ferramentas (errors.ts). */
export type StoreErrorCode =
  'network' | 'signed_out' | 'not_allowed' | 'invalid' | 'rate_limited' | 'unknown'

export class StoreError extends Error {
  readonly code: StoreErrorCode

  constructor(code: StoreErrorCode) {
    super(code)
    this.name = 'StoreError'
    this.code = code
  }
}

export interface FinancasStore {
  /** Ativas e arquivadas. */
  listAccounts: () => Promise<StoreAccount[]>
  /** Ativas e arquivadas. */
  listCategories: () => Promise<StoreCategory[]>
  /** Regras de categoria que aprendem (ADR 0014): o mesmo palpite do app e do bot. */
  listRules: () => Promise<CategoryRule[]>
  /** Todos os tetos já definidos; o core escolhe o que vale no mês. */
  listBudgets: () => Promise<BudgetRow[]>
  /** Todos os valores, para o core somar os saldos. */
  /** Valores até a data dada: parcela futura não faz parte do saldo de hoje. */
  listAmounts: (until: LocalDate) => Promise<{ accountId: string; amountCents: Cents }[]>
  /** De `first` (inclusive) até `until` (exclusive), do mais recente ao mais antigo. */
  listTransactionsBetween: (first: LocalDate, until: LocalDate) => Promise<StoreTransaction[]>
  /** Reembolsos: a parte de um gasto que alguém devolve não conta como gasto. */
  listReimbursements: () => Promise<ReimbursementLink[]>
  countPendingReview: () => Promise<number>
  /** null = não existe (ou é de outra pessoa, filtrado pela RLS). */
  getTransaction: (id: string) => Promise<StoreTransaction | null>
  createTransaction: (input: TransactionInput) => Promise<StoreTransaction>
  /** false = não achou o lançamento. */
  updateTransaction: (id: string, input: TransactionInput) => Promise<boolean>
  /**
   * Prévia de exclusão: devolve um código de uso único que vale 5 minutos.
   * Quem guarda é o banco (só o hash), então vale igual no MCP local e no
   * remoto, que não tem memória entre chamadas. null = não achou o lançamento.
   */
  previewDelete: (id: string) => Promise<string | null>
  /** Exclui só com o código da prévia; 'expired' = código errado, vencido ou já usado. */
  confirmDelete: (id: string, token: string) => Promise<DeleteOutcome>
}

export type DeleteOutcome = 'deleted' | 'expired' | 'not_found'
