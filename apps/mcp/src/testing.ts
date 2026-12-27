/**
 * Porta de dados falsa, em memória, para os testes unitários. Imita o que
 * importa do banco: ids uuid, ordem do mais recente e "não achou" sem erro.
 * Dados inventados (regra 9 do AGENTS.md).
 */
import type { BudgetRow, CategoryRule, ReimbursementLink, TransactionInput } from '@financas/core'

import type { FinancasStore, StoreAccount, StoreCategory, StoreTransaction } from './store.ts'

/** Quanto a prévia de exclusão vale, como em mcp_preview_delete. */
const PREVIEW_MS = 5 * 60 * 1000

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

export const ACCOUNTS = {
  inter: id(1),
  nubank: id(2),
  antiga: id(3),
} as const

export const CATEGORIES = {
  alimentacao: id(11),
  restaurante: id(12),
  mercado: id(13),
  transporte: id(14),
  salario: id(15),
  presentes: id(16),
} as const

export interface FakeData {
  accounts: StoreAccount[]
  categories: StoreCategory[]
  rules: CategoryRule[]
  budgets: BudgetRow[]
  transactions: StoreTransaction[]
  reimbursements: ReimbursementLink[]
}

export function sampleData(): FakeData {
  return {
    accounts: [
      {
        id: ACCOUNTS.inter,
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: 100000,
        archivedAt: null,
      },
      {
        id: ACCOUNTS.nubank,
        name: 'Cartão Nubank',
        kind: 'credit_card',
        openingBalanceCents: 0,
        archivedAt: null,
      },
      {
        id: ACCOUNTS.antiga,
        name: 'Poupança antiga',
        kind: 'savings',
        openingBalanceCents: 500,
        archivedAt: '2026-01-01T00:00:00Z',
      },
    ],
    categories: [
      {
        id: CATEGORIES.alimentacao,
        name: 'Alimentação',
        kind: 'expense',
        parentId: null,
        archivedAt: null,
      },
      {
        id: CATEGORIES.restaurante,
        name: 'Restaurante',
        kind: 'expense',
        parentId: CATEGORIES.alimentacao,
        archivedAt: null,
      },
      {
        id: CATEGORIES.mercado,
        name: 'Mercado',
        kind: 'expense',
        parentId: CATEGORIES.alimentacao,
        archivedAt: null,
      },
      {
        id: CATEGORIES.transporte,
        name: 'Transporte',
        kind: 'expense',
        parentId: null,
        archivedAt: null,
      },
      { id: CATEGORIES.salario, name: 'Salário', kind: 'income', parentId: null, archivedAt: null },
      {
        id: CATEGORIES.presentes,
        name: 'Presentes',
        kind: 'income',
        parentId: null,
        archivedAt: null,
      },
    ],
    rules: [
      {
        pattern: 'uber',
        categoryId: CATEGORIES.transporte,
        hits: 3,
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ],
    budgets: [{ categoryId: CATEGORIES.alimentacao, month: '2026-11', plannedCents: 50000 }],
    transactions: [],
    reimbursements: [],
  }
}

let counter = 1000

export function transaction(over: Partial<StoreTransaction>): StoreTransaction {
  counter += 1
  return {
    id: id(counter),
    accountId: ACCOUNTS.inter,
    categoryId: null,
    amountCents: -1000,
    occurredOn: '2026-12-10',
    description: 'Lançamento',
    status: 'confirmed',
    createdAt: '2026-12-10T12:00:00.000Z',
    importId: null,
    bankDescription: null,
    transferId: null,
    installment: null,
    ...over,
  }
}

/** O banco devolve ordenado por nome. */
const byName = <T extends { name: string }>(list: T[]) =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

export interface FakeStore extends FinancasStore {
  data: FakeData
}

export function createFakeStore(data: FakeData = sampleData(), now = () => new Date()): FakeStore {
  const sorted = (list: StoreTransaction[]) =>
    [...list].sort(
      (a, b) =>
        b.occurredOn.localeCompare(a.occurredOn) ||
        b.createdAt.localeCompare(a.createdAt) ||
        a.id.localeCompare(b.id),
    )
  const apply = (t: StoreTransaction, input: TransactionInput): StoreTransaction => ({
    ...t,
    ...input,
  })

  // Prévias de exclusão, como private.mcp_delete_previews: uma por lançamento.
  const previews = new Map<string, { token: string; at: number }>()

  return {
    data,
    listAccounts: () => Promise.resolve(byName(data.accounts)),
    listCategories: () => Promise.resolve(byName(data.categories)),
    listRules: () => Promise.resolve([...data.rules]),
    listBudgets: () => Promise.resolve([...data.budgets]),
    listAmounts: (until) =>
      Promise.resolve(
        data.transactions
          .filter((t) => t.occurredOn <= until)
          .map((t) => ({ accountId: t.accountId, amountCents: t.amountCents })),
      ),
    listTransactionsBetween: (first, until) =>
      Promise.resolve(
        sorted(data.transactions.filter((t) => t.occurredOn >= first && t.occurredOn < until)),
      ),
    listReimbursements: () => Promise.resolve([...data.reimbursements]),
    countPendingReview: () =>
      Promise.resolve(data.transactions.filter((t) => t.status === 'pending_review').length),
    getTransaction: (txId) => Promise.resolve(data.transactions.find((t) => t.id === txId) ?? null),
    createTransaction: (input) => {
      const created = apply(transaction({ createdAt: now().toISOString() }), input)
      data.transactions.push(created)
      return Promise.resolve(created)
    },
    updateTransaction: (txId, input) => {
      const index = data.transactions.findIndex((t) => t.id === txId)
      const current = data.transactions[index]
      if (current === undefined) return Promise.resolve(false)
      data.transactions[index] = apply(current, input)
      return Promise.resolve(true)
    },
    previewDelete: (txId) => {
      if (!data.transactions.some((t) => t.id === txId)) return Promise.resolve(null)
      const token = crypto.randomUUID()
      previews.set(txId, { token, at: now().getTime() })
      return Promise.resolve(token)
    },
    confirmDelete: (txId, token) => {
      const preview = previews.get(txId)
      const valid = preview?.token === token && now().getTime() - preview.at <= PREVIEW_MS
      if (!valid) {
        return Promise.resolve('expired' as const)
      }
      previews.delete(txId)
      const before = data.transactions.length
      data.transactions = data.transactions.filter((t) => t.id !== txId)
      return Promise.resolve(data.transactions.length < before ? 'deleted' : 'not_found')
    },
  }
}
