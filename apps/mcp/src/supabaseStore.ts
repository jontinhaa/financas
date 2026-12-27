/**
 * Adaptador real da porta FinancasStore: fala com o Supabase usando a sessão
 * da própria pessoa (chave publishable + login com 2FA). Quem separa os dados
 * de cada um é a RLS; por isso nada aqui filtra por user_id.
 *
 * Não importa o adaptador do app web (camadas separadas): repete as colunas
 * que precisa e confere cada linha com Zod, porque o que vem da rede é
 * entrada a validar.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { ACCOUNT_KINDS, TRANSACTION_KINDS, type TransactionInput } from '@financas/core'

import { StoreError, type FinancasStore, type StoreTransaction } from './store.ts'

/** Teto de linhas por requisição do PostgREST. */
const PAGE_SIZE = 1000

const TRANSACTION_COLUMNS =
  'id, account_id, category_id, amount_cents, occurred_on, description, status, created_at, import_id, bank_description, transfer_id, installment_number, installment_count'

const cents = z.number().refine((v) => Number.isSafeInteger(v))
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const accountRow = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(ACCOUNT_KINDS),
  opening_balance_cents: cents,
  archived_at: z.string().nullable(),
})

const categoryRow = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(TRANSACTION_KINDS),
  parent_id: z.string().nullable(),
  archived_at: z.string().nullable(),
})

const ruleRow = z.object({
  pattern: z.string(),
  category_id: z.string(),
  hits: z.number().int(),
  updated_at: z.string(),
})

const budgetRow = z.object({
  category_id: z.string(),
  month: date,
  planned_cents: cents,
})

const amountRow = z.object({ account_id: z.string(), amount_cents: cents })

const reimbursementRow = z.object({
  expense_transaction_id: z.string(),
  amount_cents: cents,
  settled_transaction_id: z.string().nullable(),
})

const transactionRow = z.object({
  id: z.string(),
  account_id: z.string(),
  category_id: z.string().nullable(),
  amount_cents: cents,
  occurred_on: date,
  description: z.string(),
  status: z.enum(['pending_review', 'confirmed']),
  created_at: z.string(),
  import_id: z.string().nullable(),
  bank_description: z.string().nullable(),
  transfer_id: z.string().nullable(),
  installment_number: z.number().int().nullable(),
  installment_count: z.number().int().nullable(),
})

function toTransaction(r: z.infer<typeof transactionRow>): StoreTransaction {
  return {
    id: r.id,
    accountId: r.account_id,
    categoryId: r.category_id,
    amountCents: r.amount_cents,
    occurredOn: r.occurred_on,
    description: r.description,
    status: r.status,
    createdAt: r.created_at,
    importId: r.import_id,
    bankDescription: r.bank_description,
    transferId: r.transfer_id,
    installment:
      r.installment_number !== null && r.installment_count !== null
        ? { number: r.installment_number, count: r.installment_count }
        : null,
  }
}

interface DbError {
  code?: string
  message: string
}

/** Resposta de RPC sem o schema gerado: o dado é conferido com Zod. */
interface RpcResponse {
  data: unknown
  error: DbError | null
}

/** Código do PostgREST/Postgres → erro esperado da porta. */
export function storeErrorFor(error: DbError): StoreError {
  switch (error.code) {
    case '':
    case undefined:
      return new StoreError('network')
    // JWT vencido ou inválido.
    case 'PGRST301':
    case 'PGRST303':
      return new StoreError('signed_out')
    // RLS ou GRANT recusou: no app, quase sempre sessão sem 2FA.
    case '42501':
      return new StoreError('not_allowed')
    // Limite de tentativas das RPCs (private.rate_limit_hit).
    case '54000':
      return new StoreError('rate_limited')
    case '23502':
    case '23503':
    case '23505':
    case '23514':
    case '22003':
    case '22P02':
    case '22023':
      return new StoreError('invalid')
    default:
      return new StoreError('unknown')
  }
}

interface Response {
  data: unknown
  error: DbError | null
}

/** Confere as linhas; linha fora do formato vira erro, nunca dado pela metade. */
function rows<T>(schema: z.ZodType<T>, response: Response): T[] {
  if (response.error !== null) throw storeErrorFor(response.error)
  const parsed = z.array(schema).safeParse(response.data ?? [])
  if (!parsed.success) throw new StoreError('unknown')
  return parsed.data
}

async function allPages<T>(
  schema: z.ZodType<T>,
  page: (from: number, to: number) => PromiseLike<Response>,
): Promise<T[]> {
  const result: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const chunk = rows(schema, await page(from, from + PAGE_SIZE - 1))
    result.push(...chunk)
    if (chunk.length < PAGE_SIZE) return result
  }
}

/** fetch rejeitado (sem rede) escapa como exceção: vira erro de rede. */
async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof StoreError) throw error
    throw new StoreError('network')
  }
}

function insertValues(v: TransactionInput) {
  return {
    account_id: v.accountId,
    category_id: v.categoryId,
    amount_cents: v.amountCents,
    occurred_on: v.occurredOn,
    description: v.description,
  }
}

/** O cliente do supabase-js sem o schema gerado: as linhas são conferidas aqui, com Zod. */
export type FinancasClient = SupabaseClient

export function createSupabaseStore(supabase: FinancasClient): FinancasStore {
  return {
    listAccounts: () =>
      guard(async () => {
        const response = await supabase
          .from('accounts')
          .select('id, name, kind, opening_balance_cents, archived_at')
          .order('name')
        return rows(accountRow, response).map((r) => ({
          id: r.id,
          name: r.name,
          kind: r.kind,
          openingBalanceCents: r.opening_balance_cents,
          archivedAt: r.archived_at,
        }))
      }),

    listCategories: () =>
      guard(async () => {
        const response = await supabase
          .from('categories')
          .select('id, name, kind, parent_id, archived_at')
          .order('name')
        return rows(categoryRow, response).map((r) => ({
          id: r.id,
          name: r.name,
          kind: r.kind,
          parentId: r.parent_id,
          archivedAt: r.archived_at,
        }))
      }),

    listRules: () =>
      guard(async () => {
        const list = await allPages(ruleRow, (from, to) =>
          supabase
            .from('category_rules')
            .select('pattern, category_id, hits, updated_at')
            .order('id')
            .range(from, to),
        )
        return list.map((r) => ({
          pattern: r.pattern,
          categoryId: r.category_id,
          hits: r.hits,
          updatedAt: r.updated_at,
        }))
      }),

    listBudgets: () =>
      guard(async () => {
        const list = await allPages(budgetRow, (from, to) =>
          supabase
            .from('budgets')
            .select('category_id, month, planned_cents')
            .order('id')
            .range(from, to),
        )
        return list.map((r) => ({
          categoryId: r.category_id,
          month: r.month.slice(0, 7),
          plannedCents: r.planned_cents,
        }))
      }),

    listAmounts: (until) =>
      guard(async () => {
        const list = await allPages(amountRow, (from, to) =>
          supabase
            .from('transactions')
            .select('account_id, amount_cents')
            .lte('occurred_on', until)
            .order('id')
            .range(from, to),
        )
        return list.map((r) => ({ accountId: r.account_id, amountCents: r.amount_cents }))
      }),

    listTransactionsBetween: (first, until) =>
      guard(async () => {
        const list = await allPages(transactionRow, (from, to) =>
          supabase
            .from('transactions')
            .select(TRANSACTION_COLUMNS)
            .gte('occurred_on', first)
            .lt('occurred_on', until)
            .order('occurred_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        )
        return list.map(toTransaction)
      }),

    listReimbursements: () =>
      guard(async () => {
        const list = await allPages(reimbursementRow, (from, to) =>
          supabase
            .from('reimbursements')
            .select('expense_transaction_id, amount_cents, settled_transaction_id')
            .order('id')
            .range(from, to),
        )
        return list.map((r) => ({
          expenseTransactionId: r.expense_transaction_id,
          amountCents: r.amount_cents,
          settledTransactionId: r.settled_transaction_id,
        }))
      }),

    countPendingReview: () =>
      guard(async () => {
        const { count, error } = await supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending_review')
        if (error !== null) throw storeErrorFor(error)
        return count ?? 0
      }),

    getTransaction: (id) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .eq('id', id)
          .limit(1)
        return rows(transactionRow, response).map(toTransaction)[0] ?? null
      }),

    createTransaction: (input) =>
      guard(async () => {
        // Como o formulário do app: lançamento feito pela própria pessoa.
        const response = await supabase
          .from('transactions')
          .insert({ ...insertValues(input), source: 'manual', status: 'confirmed' })
          .select(TRANSACTION_COLUMNS)
        const created = rows(transactionRow, response).map(toTransaction)[0]
        if (created === undefined) throw new StoreError('unknown')
        return created
      }),

    updateTransaction: (id, input) =>
      guard(async () => {
        // UPDATE de linha que não existe (ou é de outra pessoa) não dá erro:
        // só não mexe em nada. Por isso pedimos o id de volta.
        const response = await supabase
          .from('transactions')
          .update(insertValues(input))
          .eq('id', id)
          .select('id')
        return rows(z.object({ id: z.string() }), response).length > 0
      }),

    previewDelete: (id) =>
      guard(async () => {
        const response: RpcResponse = await supabase.rpc('mcp_preview_delete', { p_id: id })
        if (response.error !== null) throw storeErrorFor(response.error)
        const parsed = z.string().min(1).nullable().safeParse(response.data)
        if (!parsed.success) throw new StoreError('unknown')
        return parsed.data
      }),

    confirmDelete: (id, token) =>
      guard(async () => {
        const response: RpcResponse = await supabase.rpc('mcp_confirm_delete', {
          p_id: id,
          p_token: token,
        })
        // 22023: código errado, vencido ou já usado (a RPC não exclui nada).
        if (response.error?.code === '22023') return 'expired'
        if (response.error !== null) throw storeErrorFor(response.error)
        const parsed = z.boolean().safeParse(response.data)
        if (!parsed.success) throw new StoreError('unknown')
        return parsed.data ? 'deleted' : 'not_found'
      }),
  }
}
