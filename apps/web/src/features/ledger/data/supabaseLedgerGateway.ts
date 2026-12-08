/**
 * Adaptador real da porta LedgerGateway, sobre o supabase-js.
 *
 * Quem decide o que cada pessoa vê é a RLS; aqui só chamamos a API e
 * traduzimos o resultado. Nada de valor, descrição ou id em log.
 *
 * A entrada já chega validada pelo formulário (Zod, schemas.ts), e o banco
 * confere tudo de novo nos `check`, nas FKs compostas e no trigger das
 * categorias: quem burla o navegador bate no banco. Por isso este arquivo,
 * que entra na carga inicial, não importa o Zod (ADR 0013).
 */
import { ACCOUNT_KINDS, monthRange, TRANSACTION_KINDS } from '@financas/core'

import type { AppSupabaseClient } from '../../../lib/supabaseTypes.ts'
import { fail, ok, type LedgerResult } from '../domain/errors.ts'
import type {
  Account,
  AmountRow,
  Category,
  Transaction,
  TransactionSource,
} from '../domain/types.ts'
import { mapLedgerError, type DataError, type ErrorContext } from './errorMapping.ts'
import type { LedgerGateway } from './ledgerGateway.ts'

/**
 * Teto de linhas por requisição do PostgREST (max_rows). Listas que podem
 * passar disso são lidas em páginas: cortar em silêncio daria saldo errado.
 */
const PAGE_SIZE = 1000

const ACCOUNT_COLUMNS = 'id, name, kind, opening_balance_cents, archived_at'
const CATEGORY_COLUMNS = 'id, name, kind, parent_id, archived_at'
const TRANSACTION_COLUMNS =
  'id, account_id, category_id, amount_cents, occurred_on, description, source, status, created_at'

const SOURCES: readonly TransactionSource[] = ['manual', 'import', 'telegram', 'app_chat']
const STATUSES = ['pending_review', 'confirmed'] as const

/** Valor de enum vindo do banco. O check do banco garante; isto só estreita o tipo. */
function oneOf<T extends string>(allowed: readonly T[], value: string): T {
  const found = allowed.find((v) => v === value)
  if (found === undefined) throw new Error('valor inesperado vindo do banco')
  return found
}

interface AccountRow {
  id: string
  name: string
  kind: string
  opening_balance_cents: number
  archived_at: string | null
}
interface CategoryRow {
  id: string
  name: string
  kind: string
  parent_id: string | null
  archived_at: string | null
}
interface TransactionRow {
  id: string
  account_id: string
  category_id: string | null
  amount_cents: number
  occurred_on: string
  description: string
  source: string
  status: string
  created_at: string
}

const toAccount = (r: AccountRow): Account => ({
  id: r.id,
  name: r.name,
  kind: oneOf(ACCOUNT_KINDS, r.kind),
  openingBalanceCents: r.opening_balance_cents,
  archivedAt: r.archived_at,
})

const toCategory = (r: CategoryRow): Category => ({
  id: r.id,
  name: r.name,
  kind: oneOf(TRANSACTION_KINDS, r.kind),
  parentId: r.parent_id,
  archivedAt: r.archived_at,
})

const toTransaction = (r: TransactionRow): Transaction => ({
  id: r.id,
  accountId: r.account_id,
  categoryId: r.category_id,
  amountCents: r.amount_cents,
  occurredOn: r.occurred_on,
  description: r.description,
  source: oneOf(SOURCES, r.source),
  status: oneOf(STATUSES, r.status),
  createdAt: r.created_at,
})

interface Response<T> {
  data: T | null
  error: DataError | null
}

/** Converte a resposta, tratando erro do banco e linha fora do esperado. */
function settle<Row, T>(
  response: Response<Row>,
  convert: (row: Row) => T,
  context?: ErrorContext,
): LedgerResult<T> {
  if (response.error !== null) return fail(mapLedgerError(response.error, context))
  if (response.data === null) return fail('not_found')
  try {
    return ok(convert(response.data))
  } catch {
    return fail('unknown')
  }
}

/**
 * UPDATE e DELETE de linha que não existe (ou é de outra pessoa, filtrada pela
 * RLS) não dão erro: só não mexem em nada. Por isso pedimos o id de volta.
 */
function settleChange(
  response: Response<{ id: string }[]>,
  context?: ErrorContext,
): LedgerResult<void> {
  if (response.error !== null) return fail(mapLedgerError(response.error, context))
  return (response.data?.length ?? 0) > 0 ? ok(undefined) : fail('not_found')
}

async function fetchAllPages<Row>(
  page: (from: number, to: number) => PromiseLike<Response<Row[]>>,
): Promise<LedgerResult<Row[]>> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1)
    if (error !== null) return fail(mapLedgerError(error))
    const chunk = data ?? []
    rows.push(...chunk)
    if (chunk.length < PAGE_SIZE) return ok(rows)
  }
}

/** Erro de rede que escapou como exceção (fetch rejeitado). */
async function guard<T>(run: () => Promise<LedgerResult<T>>): Promise<LedgerResult<T>> {
  try {
    return await run()
  } catch {
    return fail('network')
  }
}

export function createSupabaseLedgerGateway(supabase: AppSupabaseClient): LedgerGateway {
  const accountContext: ErrorContext = { duplicate: 'duplicate_account' }
  const categoryContext: ErrorContext = { duplicate: 'duplicate_category' }

  return {
    listAccounts: () =>
      guard(async () => {
        const response = await supabase.from('accounts').select(ACCOUNT_COLUMNS).order('name')
        return settle(response, (rows) => rows.map(toAccount))
      }),

    createAccount: (input) =>
      guard(async () => {
        const response = await supabase
          .from('accounts')
          .insert({
            name: input.name,
            kind: input.kind,
            opening_balance_cents: input.openingBalanceCents,
          })
          .select(ACCOUNT_COLUMNS)
          .single()
        return settle(response, toAccount, accountContext)
      }),

    updateAccount: (id, input) =>
      guard(async () => {
        const response = await supabase
          .from('accounts')
          .update({
            name: input.name,
            kind: input.kind,
            opening_balance_cents: input.openingBalanceCents,
          })
          .eq('id', id)
          .select('id')
        return settleChange(response, accountContext)
      }),

    setAccountArchived: (id, archived) =>
      guard(async () => {
        const response = await supabase
          .from('accounts')
          .update({ archived_at: archived ? new Date().toISOString() : null })
          .eq('id', id)
          .select('id')
        // Desarquivar pode bater no nome único entre as ativas.
        return settleChange(response, accountContext)
      }),

    deleteAccount: (id) =>
      guard(async () => {
        const response = await supabase.from('accounts').delete().eq('id', id).select('id')
        return settleChange(response, { foreignKey: 'account_has_transactions' })
      }),

    listCategories: () =>
      guard(async () => {
        const response = await supabase.from('categories').select(CATEGORY_COLUMNS).order('name')
        return settle(response, (rows) => rows.map(toCategory))
      }),

    createCategory: (input) =>
      guard(async () => {
        const response = await supabase
          .from('categories')
          .insert({ name: input.name, kind: input.kind, parent_id: input.parentId })
          .select(CATEGORY_COLUMNS)
          .single()
        return settle(response, toCategory, categoryContext)
      }),

    updateCategory: (id, input) =>
      guard(async () => {
        const response = await supabase
          .from('categories')
          .update({ name: input.name, parent_id: input.parentId })
          .eq('id', id)
          .select('id')
        return settleChange(response, categoryContext)
      }),

    setCategoryArchived: (id, archived) =>
      guard(async () => {
        const response = await supabase
          .from('categories')
          .update({ archived_at: archived ? new Date().toISOString() : null })
          .eq('id', id)
          .select('id')
        return settleChange(response, categoryContext)
      }),

    listMonthTransactions: (month) =>
      guard(async () => {
        const { first, nextFirst } = monthRange(month)
        const rows = await fetchAllPages<TransactionRow>((from, to) =>
          supabase
            .from('transactions')
            .select(TRANSACTION_COLUMNS)
            .gte('occurred_on', first)
            .lt('occurred_on', nextFirst)
            .order('occurred_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        )
        if (!rows.ok) return rows
        try {
          return ok(rows.value.map(toTransaction))
        } catch {
          return fail('unknown')
        }
      }),

    listRecentTransactions: (limit) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .order('occurred_on', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(Math.min(Math.max(1, limit), 50))
        return settle(response, (rows) => rows.map(toTransaction))
      }),

    getTransaction: (id) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .eq('id', id)
          .maybeSingle()
        // Id que nem é uuid (URL digitada à mão): para quem vê, o item não existe.
        return settle(response, toTransaction, { malformed: 'not_found' })
      }),

    listAllAmounts: () =>
      guard(async () => {
        const rows = await fetchAllPages<{ account_id: string; amount_cents: number }>((from, to) =>
          supabase
            .from('transactions')
            .select('account_id, amount_cents')
            .order('id')
            .range(from, to),
        )
        if (!rows.ok) return rows
        return ok(
          rows.value.map((r): AmountRow => ({
            accountId: r.account_id,
            amountCents: r.amount_cents,
          })),
        )
      }),

    createTransaction: (v) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .insert({
            account_id: v.accountId,
            category_id: v.categoryId,
            amount_cents: v.amountCents,
            occurred_on: v.occurredOn,
            description: v.description,
            source: 'manual',
            status: 'confirmed',
          })
          .select(TRANSACTION_COLUMNS)
          .single()
        return settle(response, toTransaction)
      }),

    updateTransaction: (id, v) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .update({
            account_id: v.accountId,
            category_id: v.categoryId,
            amount_cents: v.amountCents,
            occurred_on: v.occurredOn,
            description: v.description,
          })
          .eq('id', id)
          .select('id')
        return settleChange(response)
      }),

    deleteTransaction: (id) =>
      guard(async () => {
        const response = await supabase.from('transactions').delete().eq('id', id).select('id')
        return settleChange(response)
      }),
  }
}
