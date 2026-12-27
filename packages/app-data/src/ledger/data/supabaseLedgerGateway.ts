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
import {
  ACCOUNT_KINDS,
  CADENCES,
  IMPORT_FORMATS,
  MONITOR_KEYS,
  monthRange,
  SERIES_STATUSES,
  seriesKeyHash,
  TRANSACTION_KINDS,
  WISH_STATUSES,
  type Bill,
  type BillCadence,
  type BillPaymentStatus,
  type BudgetRow,
  type InsightRow,
  type StoredSeries,
} from '@financas/core'

import { FunctionsHttpError } from '@supabase/supabase-js'

import { EMPTY_BILL_BOOK } from '../../bills/domain/types.ts'
import { sha256Hex } from '../../lib/importPlatform.ts'
import type { AppSupabaseClient } from '../../lib/supabaseTypes.ts'
import {
  NO_PLAN_SETTINGS,
  type PlanBook,
  type PlanFields,
  type PlanRow,
  type PlanSaved,
  type StoredPlanSettings,
} from '../../plans/domain/types.ts'
import { NO_LEFTOVERS } from '../../review/leftovers.ts'
import { fail, ok, type LedgerErrorCode, type LedgerResult } from '../domain/errors.ts'
import type {
  Account,
  AccountInput,
  AlertRecord,
  AmountRow,
  Category,
  CategoryRule,
  Goal,
  GoalAllocation,
  ImportRecord,
  MonitorSetting,
  MonthFocus,
  Reimbursement,
  Tag,
  TelegramLinkStatus,
  Transaction,
  TransactionSource,
  Wish,
} from '../domain/types.ts'
import { mapLedgerError, type DataError, type ErrorContext } from './errorMapping.ts'
import type { LedgerGateway } from './ledgerGateway.ts'

/**
 * Teto de linhas por requisição do PostgREST (max_rows). Listas que podem
 * passar disso são lidas em páginas: cortar em silêncio daria saldo errado.
 */
const PAGE_SIZE = 1000

const ACCOUNT_COLUMNS =
  'id, name, kind, opening_balance_cents, archived_at, card_closing_day, card_due_day, card_limit_cents'
const CATEGORY_COLUMNS = 'id, name, kind, parent_id, archived_at'
const TRANSACTION_COLUMNS =
  'id, account_id, category_id, amount_cents, occurred_on, description, source, status, created_at, import_id, bank_description, transfer_id, installment_group_id, installment_number, installment_count, transaction_tags(tag_id)'
/** Só o que o InsightRow usa: os painéis leem o histórico inteiro (ADR 0035). */
const INSIGHT_COLUMNS =
  'id, account_id, category_id, amount_cents, occurred_on, description, status, bank_description, transfer_id, installment_group_id, installment_number, installment_count, transaction_tags(tag_id)'
const IMPORT_COLUMNS =
  'id, account_id, format, first_date, last_date, rows_total, rows_inserted, created_at'
const RULE_COLUMNS = 'id, pattern, category_id, hits, updated_at'
const TAG_COLUMNS = 'id, name'
const BUDGET_COLUMNS = 'category_id, month, planned_cents'
const ALERT_COLUMNS = 'id, monitor_key, payload, created_at, read_at'
const MONITOR_COLUMNS = 'id, monitor_key, enabled, channel'
/** "HH:MM" (o banco devolve "HH:MM:SS"). */
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
const REIMBURSEMENT_COLUMNS =
  'id, expense_transaction_id, debtor_name, amount_cents, settled_on, settled_transaction_id, created_at'
const WISH_COLUMNS =
  'id, title, amount_cents, installment_count, account_id, status, remind_on, decided_on, created_at'
const PLAN_COLUMNS =
  'wish_id, kind, priority, price_source, price_as_of, target_month, target_is_firm, trade_in_cents, saved_elsewhere_cents, chosen_monthly_cents, details, offers, last_snapshot'
const SERIES_COLUMNS = 'id, series_key, cadence, status, anchor_on, amount_cents, transaction_id'
/** Token do link de vínculo com o Telegram: 128 bits em base64url (ADR 0018). */
const TELEGRAM_TOKEN = /^[A-Za-z0-9_-]{22}$/
/** Ids por requisição em listTransactionsByIds (cada uuid ocupa 37 caracteres na URL). */
const ID_BATCH = 100
/** Histórico de importações mostrado na tela. */
const IMPORT_HISTORY_LIMIT = 20

/** Violação de chave única no Postgres. */
const UNIQUE_VIOLATION = '23505'
/**
 * Chave do aparelho na mesma coluna única do hash de importação (ADR 0043). O
 * prefixo separa as duas: hash de extrato é só hexadecimal.
 */
const deviceHash = (key: string) => `app:${key}`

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
  card_closing_day: number | null
  card_due_day: number | null
  card_limit_cents: number | null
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
  import_id: string | null
  bank_description: string | null
  transfer_id: string | null
  installment_group_id: string | null
  installment_number: number | null
  installment_count: number | null
  transaction_tags: { tag_id: string }[]
}
type InsightDbRow = Omit<TransactionRow, 'source' | 'created_at' | 'import_id'>
interface ImportRow {
  id: string
  account_id: string
  format: string
  first_date: string
  last_date: string
  rows_total: number
  rows_inserted: number
  created_at: string
}
interface RuleRow {
  id: string
  pattern: string
  category_id: string
  hits: number
  updated_at: string
}

const toAccount = (r: AccountRow): Account => ({
  id: r.id,
  name: r.name,
  kind: oneOf(ACCOUNT_KINDS, r.kind),
  openingBalanceCents: r.opening_balance_cents,
  archivedAt: r.archived_at,
  // O check do banco garante os dois dias em conta cartão e nada nas outras.
  card:
    r.card_closing_day === null || r.card_due_day === null
      ? null
      : {
          closingDay: r.card_closing_day,
          dueDay: r.card_due_day,
          limitCents: r.card_limit_cents,
        },
})

/** Colunas do cartão: em conta comum, tudo null (o check do banco exige). */
const cardColumns = (input: AccountInput) => ({
  card_closing_day: input.card?.closingDay ?? null,
  card_due_day: input.card?.dueDay ?? null,
  card_limit_cents: input.card?.limitCents ?? null,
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
  importId: r.import_id,
  bankDescription: r.bank_description,
  tagIds: r.transaction_tags.map((t) => t.tag_id),
  transferId: r.transfer_id,
  installment:
    r.installment_group_id === null || r.installment_number === null || r.installment_count === null
      ? null
      : {
          groupId: r.installment_group_id,
          number: r.installment_number,
          count: r.installment_count,
        },
})

/** Parcela só com as três colunas juntas, como em toTransaction. */
const toInsightRow = (r: InsightDbRow): InsightRow => {
  const installment =
    r.installment_group_id !== null && r.installment_number !== null && r.installment_count !== null
  return {
    id: r.id,
    accountId: r.account_id,
    categoryId: r.category_id,
    amountCents: r.amount_cents,
    occurredOn: r.occurred_on,
    transferId: r.transfer_id,
    description: r.description,
    bankDescription: r.bank_description,
    tagIds: r.transaction_tags.map((t) => t.tag_id),
    status: oneOf(STATUSES, r.status),
    installmentGroupId: installment ? r.installment_group_id : null,
    installmentNumber: installment ? r.installment_number : null,
    installmentCount: installment ? r.installment_count : null,
  }
}

const toImport = (r: ImportRow): ImportRecord => ({
  id: r.id,
  accountId: r.account_id,
  format: oneOf(IMPORT_FORMATS, r.format),
  firstDate: r.first_date,
  lastDate: r.last_date,
  rowsTotal: r.rows_total,
  rowsInserted: r.rows_inserted,
  createdAt: r.created_at,
})

const toRule = (r: RuleRow): CategoryRule => ({
  id: r.id,
  pattern: r.pattern,
  categoryId: r.category_id,
  hits: r.hits,
  updatedAt: r.updated_at,
})

const toTag = (r: Tag): Tag => ({ id: r.id, name: r.name })

interface BudgetDbRow {
  category_id: string
  month: string
  planned_cents: number
}

/** O banco guarda o mês como data do dia 1 ("2026-12-01"); o core usa "2026-12". */
const toBudget = (r: BudgetDbRow): BudgetRow => ({
  categoryId: r.category_id,
  month: r.month.slice(0, 7),
  plannedCents: r.planned_cents,
})

interface ReimbursementRow {
  id: string
  expense_transaction_id: string
  debtor_name: string
  amount_cents: number
  settled_on: string | null
  settled_transaction_id: string | null
  created_at: string
}

const toReimbursement = (r: ReimbursementRow): Reimbursement => ({
  id: r.id,
  expenseTransactionId: r.expense_transaction_id,
  debtorName: r.debtor_name,
  amountCents: r.amount_cents,
  settledOn: r.settled_on,
  settledTransactionId: r.settled_transaction_id,
  createdAt: r.created_at,
})

interface WishRow {
  id: string
  title: string
  amount_cents: number
  installment_count: number | null
  account_id: string | null
  status: string
  remind_on: string
  decided_on: string | null
  created_at: string
}

const toWish = (r: WishRow): Wish => ({
  id: r.id,
  title: r.title,
  amountCents: r.amount_cents,
  installmentCount: r.installment_count,
  accountId: r.account_id,
  status: oneOf(WISH_STATUSES, r.status),
  remindOn: r.remind_on,
  decidedOn: r.decided_on,
  createdAt: r.created_at,
})

interface SeriesRow {
  id: string
  series_key: string
  cadence: string
  status: string
  anchor_on: string | null
  amount_cents: number | null
  transaction_id: string | null
}

const toSeries = (r: SeriesRow): StoredSeries => ({
  id: r.id,
  seriesKey: r.series_key,
  cadence: oneOf(CADENCES, r.cadence),
  status: oneOf(SERIES_STATUSES, r.status),
  anchorOn: r.anchor_on,
  amountCents: r.amount_cents,
  transactionId: r.transaction_id,
})

const BILL_COLUMNS =
  'id, name, amount_cents, varies, cadence, first_due_on, ends_on, category_id, account_id, series_key, other_series'

interface BillRow {
  id: string
  name: string
  amount_cents: number
  varies: boolean
  cadence: string
  first_due_on: string
  ends_on: string | null
  category_id: string | null
  account_id: string | null
  series_key: string | null
  other_series: string[]
}

interface BillPaymentRow {
  bill_id: string
  due_on: string
  status: string
  transaction_id: string | null
}

const toBill = (r: BillRow): Bill => ({
  id: r.id,
  name: r.name,
  amountCents: r.amount_cents,
  varies: r.varies,
  // O banco confere (check constraint).
  cadence: r.cadence as BillCadence,
  firstDueOn: r.first_due_on,
  endsOn: r.ends_on,
  categoryId: r.category_id,
  accountId: r.account_id,
  seriesKey: r.series_key,
  otherSeries: r.other_series,
})

interface PlanTableRow {
  wish_id: string
  kind: string
  priority: number
  price_source: string
  price_as_of: string
  target_month: string | null
  target_is_firm: boolean
  trade_in_cents: number
  saved_elsewhere_cents: number
  chosen_monthly_cents: number | null
  details: unknown
  offers: unknown
  last_snapshot: unknown
}

interface DepositRow {
  id: string
  wish_id: string
  amount_cents: number
  happened_on: string
}

interface PlanProfileRow {
  plan_reserve_months: number | null
  plan_income_cents: number | null
  plan_spending_cents: number | null
}

const toPlanRow = (r: PlanTableRow): PlanRow => ({
  wishId: r.wish_id,
  kind: r.kind,
  priority: r.priority,
  priceSource: r.price_source,
  priceAsOf: r.price_as_of,
  targetMonth: r.target_month,
  targetIsFirm: r.target_is_firm,
  tradeInCents: r.trade_in_cents,
  savedElsewhereCents: r.saved_elsewhere_cents,
  chosenMonthlyCents: r.chosen_monthly_cents,
  details: r.details,
  offers: r.offers,
  lastSnapshot: r.last_snapshot,
})

const planColumns = (f: PlanFields) => ({
  kind: f.kind,
  priority: f.priority,
  price_source: f.priceSource,
  price_as_of: f.priceAsOf,
  target_month: f.targetMonth,
  target_is_firm: f.targetIsFirm,
  trade_in_cents: f.tradeInCents,
  saved_elsewhere_cents: f.savedElsewhereCents,
  chosen_monthly_cents: f.chosenMonthlyCents,
  details: { ...f.details },
  offers: [...f.offers],
})

const toPlanSettings = (r: PlanProfileRow | null): StoredPlanSettings =>
  r === null
    ? NO_PLAN_SETTINGS
    : {
        reserveMonths: r.plan_reserve_months,
        incomeCents: r.plan_income_cents,
        spendingCents: r.plan_spending_cents,
      }

const EMPTY_PLAN_BOOK: PlanBook = {
  available: false,
  plans: [],
  deposits: [],
  allocations: [],
  settings: NO_PLAN_SETTINGS,
}

interface GoalRow {
  id: string
  name: string
  target_cents: number | null
  archived_at: string | null
}

const toGoal = (r: GoalRow): Goal => ({
  id: r.id,
  name: r.name,
  targetCents: r.target_cents,
  archived: r.archived_at !== null,
})

interface AllocationRow {
  id: string
  goal_id: string
  month: string
  amount_cents: number
}

const toAllocation = (r: AllocationRow): GoalAllocation => ({
  id: r.id,
  goalId: r.goal_id,
  month: r.month.slice(0, 7),
  amountCents: r.amount_cents,
})

interface FocusRow {
  id: string
  filter: unknown
}

/**
 * O filtro do foco vindo do banco (o check da tabela já garante o formato).
 * Conferido à mão, sem o Zod, porque este arquivo entra na carga inicial.
 */
function toFocus(r: FocusRow): MonthFocus {
  const f = r.filter as { month?: unknown; categoryId?: unknown; maxCount?: unknown } | null
  if (
    typeof f?.month !== 'string' ||
    typeof f.categoryId !== 'string' ||
    typeof f.maxCount !== 'number'
  ) {
    throw new Error('valor inesperado vindo do banco')
  }
  return { id: r.id, month: f.month, categoryId: f.categoryId, maxCount: f.maxCount }
}

interface AlertRow {
  id: string
  monitor_key: string
  payload: unknown
  created_at: string
  read_at: string | null
}
interface MonitorRow {
  id: string
  monitor_key: string | null
  enabled: boolean
  channel: string
}

const toAlert = (r: AlertRow): AlertRecord => ({
  id: r.id,
  monitorKey: oneOf(MONITOR_KEYS, r.monitor_key),
  payload: r.payload,
  createdAt: r.created_at,
  readAt: r.read_at,
})

const toMonitor = (r: MonitorRow): MonitorSetting => ({
  id: r.id,
  monitorKey: oneOf(MONITOR_KEYS, r.monitor_key ?? ''),
  enabled: r.enabled,
  channel: r.channel === 'app' ? 'app' : 'telegram',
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

  /** O hash da chave com o id de quem está logado (ADR 0027). */
  async function hashForSession(seriesKey: string): Promise<LedgerResult<string>> {
    const { data } = await supabase.auth.getSession()
    const userId = data.session?.user.id
    if (userId === undefined) return fail('unknown')
    return ok(await seriesKeyHash(userId, seriesKey, sha256Hex))
  }

  /** Atualiza a linha do plano ou cria a que falta (desejo antigo da geladeira). */
  async function savePlanFields(
    wishId: string,
    fields: PlanFields,
  ): Promise<LedgerResult<PlanSaved>> {
    const columns = planColumns(fields)
    const updated = await supabase
      .from('purchase_plans')
      .update(columns)
      .eq('wish_id', wishId)
      .select('wish_id')
    let error = updated.error
    if (error === null && (updated.data ?? []).length === 0) {
      error = (await supabase.from('purchase_plans').insert({ wish_id: wishId, ...columns })).error
    }
    if (error === null) return ok({ details: true })
    const code = mapLedgerError(error)
    return code === 'not_available' ? ok({ details: false }) : fail(code)
  }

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
            ...cardColumns(input),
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
            ...cardColumns(input),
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

    listRecentTransactions: (limit, until) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .lte('occurred_on', until)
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

    listAllAmounts: (until) =>
      guard(async () => {
        const rows = await fetchAllPages<{ account_id: string; amount_cents: number }>((from, to) =>
          supabase
            .from('transactions')
            .select('account_id, amount_cents')
            .lte('occurred_on', until)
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

    createTransaction: (v, key) =>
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
            ...(key === undefined ? {} : { import_hash: deviceHash(key) }),
          })
          .select(TRANSACTION_COLUMNS)
          .single()
        if (key === undefined || response.error?.code !== UNIQUE_VIOLATION) {
          return settle(response, toTransaction)
        }
        // A tentativa anterior chegou; só a resposta se perdeu.
        const saved = await supabase
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .eq('import_hash', deviceHash(key))
          .maybeSingle()
        return settle(saved, toTransaction)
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

    listAccountTransactions: (accountIds) =>
      guard(async () => {
        if (accountIds.length === 0) return ok([])
        return transactionsInPages((from, to) =>
          supabase
            .from('transactions')
            .select(TRANSACTION_COLUMNS)
            .in('account_id', [...accountIds])
            .order('occurred_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        )
      }),

    createInstallmentPurchase: (input, key) =>
      guard(async () => {
        if (key !== undefined) {
          const { error } = await supabase.from('transactions').insert(
            input.parcels.map((p, index) => ({
              account_id: input.accountId,
              category_id: input.categoryId,
              amount_cents: p.amountCents,
              occurred_on: p.occurredOn,
              description: input.description,
              source: 'manual',
              status: 'confirmed',
              installment_group_id: key,
              installment_number: index + 1,
              installment_count: input.parcels.length,
            })),
          )
          // Número de parcela repetido no grupo: a tentativa anterior chegou.
          return error === null || error.code === UNIQUE_VIOLATION
            ? ok(key)
            : fail(mapLedgerError(error))
        }
        const { data, error } = await supabase.rpc('create_installment_purchase', {
          p_account_id: input.accountId,
          p_description: input.description,
          p_parcels: input.parcels.map((p) => ({
            occurred_on: p.occurredOn,
            amount_cents: p.amountCents,
          })),
          ...(input.categoryId === null ? {} : { p_category_id: input.categoryId }),
        })
        return error === null ? ok(data) : fail(mapLedgerError(error))
      }),

    deleteInstallmentGroup: (groupId) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .delete()
          .eq('installment_group_id', groupId)
          .select('id')
        return settleChange(response)
      }),

    createTransfer: (input, key) =>
      guard(async () => {
        if (key !== undefined) {
          const leg = {
            occurred_on: input.occurredOn,
            description: input.description,
            source: 'manual',
            status: 'confirmed',
            transfer_id: key,
          }
          const { error } = await supabase.from('transactions').insert([
            { ...leg, account_id: input.fromAccountId, amount_cents: -input.amountCents },
            { ...leg, account_id: input.toAccountId, amount_cents: input.amountCents },
          ])
          if (error === null) return ok(key)
          const code = mapLedgerError(error)
          if (code !== 'transfer_unbalanced') return fail(code)
          // Quatro pernas com a mesma chave: o banco recusou a repetição, e o par já existe.
          const { count, error: readError } = await supabase
            .from('transactions')
            .select('id', { count: 'exact', head: true })
            .eq('transfer_id', key)
          if (readError !== null) return fail(mapLedgerError(readError))
          return count === 2 ? ok(key) : fail(code)
        }
        const { data, error } = await supabase.rpc('create_transfer', {
          p_from_account_id: input.fromAccountId,
          p_to_account_id: input.toAccountId,
          p_amount_cents: input.amountCents,
          p_occurred_on: input.occurredOn,
          p_description: input.description,
        })
        return error === null ? ok(data) : fail(mapLedgerError(error))
      }),

    getLedgerMark: () =>
      guard(async () => {
        const [rows, tags] = await Promise.all([
          supabase
            .from('transactions')
            .select('updated_at', { count: 'exact' })
            .order('updated_at', { ascending: false })
            .limit(1),
          supabase
            .from('transaction_tags')
            .select('created_at', { count: 'exact' })
            .order('created_at', { ascending: false })
            .limit(1),
        ])
        const error = rows.error ?? tags.error
        if (error !== null) return fail(mapLedgerError(error))
        return ok(
          [rows.count, rows.data?.[0]?.updated_at, tags.count, tags.data?.[0]?.created_at].join(
            '|',
          ),
        )
      }),

    listCreated: (keys) =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .select('id, import_hash')
          .in('import_hash', keys.map(deviceHash))
        return settle(response, (rows) =>
          rows.map((r) => ({ id: r.id, key: (r.import_hash ?? '').slice(deviceHash('').length) })),
        )
      }),

    cancelCreate: (kind, key) =>
      guard(async () => {
        const removal = supabase.from('transactions').delete()
        const { error } = await (kind === 'transaction'
          ? removal.eq('import_hash', deviceHash(key))
          : removal.eq(kind === 'transfer' ? 'transfer_id' : 'installment_group_id', key))
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    importTransactions: (accountId, format, rows) =>
      guard(async () => {
        const { data, error } = await supabase.rpc('import_transactions', {
          p_account_id: accountId,
          p_format: format,
          p_rows: rows.map((r) => ({
            occurred_on: r.occurredOn,
            amount_cents: r.amountCents,
            description: r.description,
            import_hash: r.importHash,
            category_id: r.categoryId,
          })),
        })
        if (error !== null) return fail(mapLedgerError(error))
        const row = (data as ImportResultRow[] | null)?.[0]
        if (row === undefined) return fail('unknown')
        return ok({
          importId: row.new_import_id,
          inserted: row.inserted_count,
          existing: row.existing_count,
        })
      }),

    listImports: () =>
      guard(async () => {
        const response = await supabase
          .from('imports')
          .select(IMPORT_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(IMPORT_HISTORY_LIMIT)
        return settle(response, (rows) => rows.map(toImport))
      }),

    deleteImport: (id) =>
      guard(async () => {
        const response = await supabase.from('imports').delete().eq('id', id).select('id')
        return settleChange(response)
      }),

    listPendingReview: () =>
      guard(async () =>
        transactionsInPages((from, to) =>
          supabase
            .from('transactions')
            .select(TRANSACTION_COLUMNS)
            .eq('status', 'pending_review')
            .order('occurred_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        ),
      ),

    countPendingReview: () =>
      guard(async () => {
        const { count, error } = await supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending_review')
        if (error !== null) return fail(mapLedgerError(error))
        return ok(count ?? 0)
      }),

    listManualTransactions: (accountIds, from, to) =>
      guard(async () => {
        if (accountIds.length === 0) return ok([])
        return transactionsInPages((start, end) =>
          supabase
            .from('transactions')
            .select(TRANSACTION_COLUMNS)
            .neq('source', 'import')
            .in('account_id', [...accountIds])
            .gte('occurred_on', from)
            .lte('occurred_on', to)
            .order('occurred_on', { ascending: false })
            .order('id')
            .range(start, end),
        )
      }),

    confirmReview: (items) =>
      guard(async () => {
        // O banco aceita até 5.000 por chamada; a fila pode ter mais. Lote a
        // lote: se um falhar, os anteriores já ficaram confirmados e somem da
        // fila no recarregamento.
        let confirmed = 0
        for (let start = 0; start < items.length; start += PAGE_SIZE) {
          const { data, error } = await supabase.rpc('confirm_review', {
            p_items: items.slice(start, start + PAGE_SIZE).map((i) => ({
              id: i.id,
              category_id: i.categoryId,
              pattern: i.pattern,
            })),
          })
          if (error !== null) return fail(mapLedgerError(error))
          confirmed += data
        }
        return ok(confirmed)
      }),

    mergeDuplicate: (importedId, manualId, categoryId) =>
      guard(async () => {
        const { data, error } = await supabase.rpc('merge_manual_duplicate', {
          p_imported_id: importedId,
          p_manual_id: manualId,
          ...(categoryId === null ? {} : { p_category_id: categoryId }),
        })
        return error === null ? ok(data) : fail(mapLedgerError(error))
      }),

    // A fatura automática do cartão Inter só existe na instância pessoal: aqui
    // não há linhas para decidir, e a tela de compras do banco fica vazia.
    getInvoiceLeftovers: () => Promise.resolve(ok(NO_LEFTOVERS)),

    settleInvoiceLine: () => Promise.resolve(fail('not_available')),

    checkInvoice: () => Promise.resolve(fail('not_available')),

    markCardPayment: (importedId, fromAccountId) =>
      guard(async () => {
        const { data, error } = await supabase.rpc('mark_card_payment', {
          p_imported_id: importedId,
          p_from_account_id: fromAccountId,
        })
        return error === null ? ok(data) : fail(mapLedgerError(error))
      }),

    pairAsTransfer: (firstId, secondId) =>
      guard(async () => {
        const transferId = crypto.randomUUID()
        // Um comando só: a conferência das duas pontas roda no fim dele, e um
        // valor que não bate desfaz tudo.
        const { data, error } = await supabase
          .from('transactions')
          .update({ transfer_id: transferId, category_id: null, status: 'confirmed' })
          .in('id', [firstId, secondId])
          .is('transfer_id', null)
          .is('installment_group_id', null)
          .select('id')
        if (error !== null) return fail(mapLedgerError(error))
        return data.length === 2 ? ok(transferId) : fail('not_found')
      }),

    listRules: () =>
      guard(async () => {
        const response = await supabase.from('category_rules').select(RULE_COLUMNS).order('pattern')
        return settle(response, (rows) => rows.map(toRule))
      }),

    learnRules: (lessons) =>
      guard(async () => {
        if (lessons.length === 0) return ok(undefined)
        const { error } = await supabase.rpc('learn_category_rules', {
          p_rules: lessons.map((l) => ({ pattern: l.pattern, category_id: l.categoryId })),
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    updateRule: (id, categoryId) =>
      guard(async () => {
        const response = await supabase
          .from('category_rules')
          .update({ category_id: categoryId })
          .eq('id', id)
          .select('id')
        return settleChange(response)
      }),

    deleteRule: (id) =>
      guard(async () => {
        const response = await supabase.from('category_rules').delete().eq('id', id).select('id')
        return settleChange(response)
      }),

    listTags: () =>
      guard(async () => {
        const response = await supabase.from('tags').select(TAG_COLUMNS).order('name')
        return settle(response, (rows) => rows.map(toTag))
      }),

    createTag: (name) =>
      guard(async () => {
        const response = await supabase
          .from('tags')
          .insert({ name: name.trim() })
          .select(TAG_COLUMNS)
          .single()
        return settle(response, toTag, { duplicate: 'duplicate_tag' })
      }),

    deleteTag: (id) =>
      guard(async () => {
        const response = await supabase.from('tags').delete().eq('id', id).select('id')
        return settleChange(response)
      }),

    setTransactionTags: (transactionId, tagIds) =>
      guard(async () => {
        const { error } = await supabase.rpc('set_transaction_tags', {
          p_transaction_id: transactionId,
          p_tag_ids: [...tagIds],
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    listTransactionsBetween: (first, until) =>
      guard(() =>
        transactionsInPages((from, to) =>
          supabase
            .from('transactions')
            .select(TRANSACTION_COLUMNS)
            .gte('occurred_on', first)
            .lt('occurred_on', until)
            .order('occurred_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        ),
      ),

    listTransactionsByIds: (ids) =>
      guard(async () => {
        const unique = [...new Set(ids)]
        const found: Transaction[] = []
        // Lotes pequenos: a lista de ids vai na URL.
        for (let start = 0; start < unique.length; start += ID_BATCH) {
          const response = await supabase
            .from('transactions')
            .select(TRANSACTION_COLUMNS)
            .in('id', unique.slice(start, start + ID_BATCH))
          const batch = settle(response, (rows) => rows.map(toTransaction))
          if (!batch.ok) return batch
          found.push(...batch.value)
        }
        return ok(found)
      }),

    firstTransactionDate: () =>
      guard(async () => {
        const response = await supabase
          .from('transactions')
          .select('occurred_on')
          .order('occurred_on')
          .limit(1)
        return settle(response, (rows) => rows[0]?.occurred_on ?? null)
      }),

    listInsightRows: () =>
      guard(async () => {
        // Ordem total (data e id): sem ela, a paginação pode repetir ou pular linha.
        const rows = await fetchAllPages<InsightDbRow>((from, to) =>
          supabase
            .from('transactions')
            .select(INSIGHT_COLUMNS)
            .order('occurred_on')
            .order('id')
            .range(from, to),
        )
        if (!rows.ok) return rows
        try {
          return ok(rows.value.map(toInsightRow))
        } catch {
          return fail('unknown')
        }
      }),

    listBudgets: () =>
      guard(async () => {
        const rows = await fetchAllPages<BudgetDbRow>((from, to) =>
          supabase.from('budgets').select(BUDGET_COLUMNS).order('id').range(from, to),
        )
        if (!rows.ok) return rows
        return ok(rows.value.map(toBudget))
      }),

    setBudget: (categoryId, month, plannedCents) =>
      guard(async () => {
        const { error } = await supabase.rpc('set_budget', {
          p_category_id: categoryId,
          p_month: monthRange(month).first,
          p_planned_cents: plannedCents,
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    listReimbursements: () =>
      guard(async () => {
        const rows = await fetchAllPages<ReimbursementRow>((from, to) =>
          supabase
            .from('reimbursements')
            .select(REIMBURSEMENT_COLUMNS)
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        )
        if (!rows.ok) return rows
        return ok(rows.value.map(toReimbursement))
      }),

    createReimbursement: (input) =>
      guard(async () => {
        const response = await supabase
          .from('reimbursements')
          .insert({
            expense_transaction_id: input.expenseTransactionId,
            debtor_name: input.debtorName,
            amount_cents: input.amountCents,
          })
          .select(REIMBURSEMENT_COLUMNS)
          .single()
        return settle(response, toReimbursement)
      }),

    settleReimbursement: (id, settlement) =>
      guard(async () => {
        const response = await supabase
          .from('reimbursements')
          .update(
            'transactionId' in settlement
              ? { settled_transaction_id: settlement.transactionId }
              : { settled_transaction_id: null, settled_on: settlement.on },
          )
          .eq('id', id)
          .select('id')
        return settleChange(response)
      }),

    receiveReimbursementPart: (id, expectedCents, receivedCents, settlement) =>
      guard(async () => {
        const { error } = await supabase.rpc('receive_reimbursement_part', {
          p_id: id,
          p_expected_cents: expectedCents,
          p_received_cents: receivedCents,
          ...('transactionId' in settlement
            ? { p_transaction_id: settlement.transactionId }
            : { p_on: settlement.on }),
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    reopenReimbursement: (id) =>
      guard(async () => {
        const response = await supabase
          .from('reimbursements')
          .update({ settled_transaction_id: null, settled_on: null })
          .eq('id', id)
          .select('id')
        return settleChange(response)
      }),

    deleteReimbursement: (id) =>
      guard(async () => {
        const response = await supabase.from('reimbursements').delete().eq('id', id).select('id')
        return settleChange(response)
      }),

    getBillBook: () =>
      guard(async () => {
        const [bills, payments] = await Promise.all([
          supabase.from('bills').select(BILL_COLUMNS).order('created_at').order('id'),
          fetchAllPages<BillPaymentRow>((from, to) =>
            supabase
              .from('bill_payments')
              .select('bill_id, due_on, status, transaction_id')
              .order('due_on')
              .order('bill_id')
              .range(from, to),
          ),
        ])
        const error = bills.error === null ? null : mapLedgerError(bills.error)
        // Banco sem a migration das contas: a tela segue com o que o app acha sozinho.
        if (error === 'not_available') return ok(EMPTY_BILL_BOOK)
        if (error !== null) return fail(error)
        if (!payments.ok) return payments
        return ok({
          available: true,
          bills: (bills.data ?? []).map(toBill),
          payments: payments.value.map((p) => ({
            billId: p.bill_id,
            dueOn: p.due_on,
            status: p.status as BillPaymentStatus,
            transactionId: p.transaction_id,
          })),
        })
      }),

    saveBill: (bill) =>
      guard(async () => {
        const { error } = await supabase.from('bills').upsert(
          {
            id: bill.id,
            name: bill.name,
            amount_cents: bill.amountCents,
            varies: bill.varies,
            cadence: bill.cadence,
            first_due_on: bill.firstDueOn,
            ends_on: bill.endsOn,
            category_id: bill.categoryId,
            account_id: bill.accountId,
            series_key: bill.seriesKey,
            other_series: [...(bill.otherSeries ?? [])],
          },
          { onConflict: 'id' },
        )
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    deleteBill: (id) =>
      guard(async () =>
        settleChange(await supabase.from('bills').delete().eq('id', id).select('id')),
      ),

    saveBillPayment: (payment) =>
      guard(async () => {
        const { error } = await supabase.from('bill_payments').upsert(
          {
            bill_id: payment.billId,
            due_on: payment.dueOn,
            status: payment.status,
            transaction_id: payment.transactionId,
          },
          { onConflict: 'bill_id,due_on' },
        )
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    deleteBillPayment: (billId, dueOn) =>
      guard(async () => {
        const { error } = await supabase
          .from('bill_payments')
          .delete()
          .eq('bill_id', billId)
          .eq('due_on', dueOn)
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    getPlanBook: () =>
      guard(async () => {
        const [plans, deposits, allocations, profile] = await Promise.all([
          supabase
            .from('purchase_plans')
            .select(PLAN_COLUMNS)
            .order('priority')
            .order('created_at'),
          fetchAllPages<DepositRow>((from, to) =>
            supabase
              .from('purchase_plan_deposits')
              .select('id, wish_id, amount_cents, happened_on')
              .order('happened_on')
              .order('id')
              .range(from, to),
          ),
          supabase
            .from('goal_allocations')
            .select('amount_cents, goals!inner(wish_id)')
            .not('goals.wish_id', 'is', null),
          supabase
            .from('profiles')
            .select('plan_reserve_months, plan_income_cents, plan_spending_cents')
            .maybeSingle(),
        ])
        // Banco sem a migration dos planos: os desejos seguem, sem detalhes.
        const errors = [plans, allocations, profile].flatMap((r) =>
          r.error === null ? [] : [mapLedgerError(r.error)],
        )
        if (!deposits.ok) errors.push(deposits.error)
        if (errors.includes('not_available')) return ok(EMPTY_PLAN_BOOK)
        const [error] = errors
        if (error !== undefined) return fail(error)
        if (!deposits.ok) return deposits
        try {
          return ok({
            available: true,
            plans: (plans.data ?? []).map(toPlanRow),
            deposits: deposits.value.map((d) => ({
              id: d.id,
              wishId: d.wish_id,
              amountCents: d.amount_cents,
              happenedOn: d.happened_on,
            })),
            allocations: (allocations.data ?? []).flatMap((a) =>
              a.goals.wish_id === null
                ? []
                : [{ wishId: a.goals.wish_id, amountCents: a.amount_cents }],
            ),
            settings: toPlanSettings(profile.data),
          })
        } catch {
          return fail('unknown')
        }
      }),

    createPlan: (wish, fields) =>
      guard(async () => {
        const created = await supabase
          .from('wishes')
          .insert({ id: wish.id, title: wish.title, amount_cents: wish.amountCents })
        // Repetição depois de uma queda: o desejo já está lá.
        if (created.error !== null && created.error.code !== '23505') {
          return fail(mapLedgerError(created.error))
        }
        return savePlanFields(wish.id, fields)
      }),

    updatePlan: (wish, fields) =>
      guard(async () => {
        const response = await supabase
          .from('wishes')
          .update({ title: wish.title, amount_cents: wish.amountCents })
          .eq('id', wish.id)
          .select('id')
        const changed = settleChange(response)
        return changed.ok ? savePlanFields(wish.id, fields) : changed
      }),

    addPlanDeposit: (deposit) =>
      guard(async () => {
        const { error } = await supabase.from('purchase_plan_deposits').insert({
          id: deposit.id,
          wish_id: deposit.wishId,
          amount_cents: deposit.amountCents,
          happened_on: deposit.happenedOn,
        })
        // O mesmo toque chegou duas vezes: já está separado.
        if (error === null || error.code === '23505') return ok(undefined)
        return fail(mapLedgerError(error))
      }),

    deletePlanDeposit: (id) =>
      guard(async () => {
        const { error } = await supabase.from('purchase_plan_deposits').delete().eq('id', id)
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    savePlanSettings: (settings) =>
      guard(async () => {
        const { data } = await supabase.auth.getSession()
        const userId = data.session?.user.id
        if (userId === undefined) return fail('session_expired')
        const response = await supabase
          .from('profiles')
          .update({
            plan_reserve_months: settings.reserveMonths,
            plan_income_cents: settings.incomeCents,
            plan_spending_cents: settings.spendingCents,
          })
          .eq('user_id', userId)
          .select('user_id')
        if (response.error !== null) return fail(mapLedgerError(response.error))
        return response.data.length > 0 ? ok(undefined) : fail('not_found')
      }),

    savePlanSnapshot: (wishId, snapshot) =>
      guard(async () => {
        const response = await supabase
          .from('purchase_plans')
          .update({ last_snapshot: { ...snapshot } })
          .eq('wish_id', wishId)
          .select('wish_id')
        if (response.error !== null) return fail(mapLedgerError(response.error))
        return response.data.length > 0 ? ok(undefined) : fail('not_found')
      }),

    listWishes: () =>
      guard(async () => {
        const rows = await fetchAllPages<WishRow>((from, to) =>
          supabase
            .from('wishes')
            .select(WISH_COLUMNS)
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        )
        if (!rows.ok) return rows
        try {
          return ok(rows.value.map(toWish))
        } catch {
          return fail('unknown')
        }
      }),

    createWish: (input) =>
      guard(async () => {
        const response = await supabase
          .from('wishes')
          .insert({
            title: input.title,
            amount_cents: input.amountCents,
            installment_count: input.installmentCount,
            account_id: input.accountId,
          })
          .select(WISH_COLUMNS)
          .single()
        return settle(response, toWish)
      }),

    setWishStatus: (id, status) =>
      guard(async () => {
        const response = await supabase.from('wishes').update({ status }).eq('id', id).select('id')
        return settleChange(response)
      }),

    deleteWish: (id) =>
      guard(async () => {
        const response = await supabase.from('wishes').delete().eq('id', id).select('id')
        return settleChange(response)
      }),

    listSeriesDecisions: () =>
      guard(async () => {
        const rows = await fetchAllPages<SeriesRow>((from, to) =>
          supabase.from('recurring_series').select(SERIES_COLUMNS).order('id').range(from, to),
        )
        if (!rows.ok) return rows
        try {
          return ok(rows.value.map(toSeries))
        } catch {
          return fail('unknown')
        }
      }),

    hashSeriesKey: (seriesKey) => guard(() => hashForSession(seriesKey)),

    createSeriesDecision: (input) =>
      guard(async () => {
        const hash = await hashForSession(input.seriesKey)
        if (!hash.ok) return hash
        const { error } = await supabase.from('recurring_series').insert({
          series_key: hash.value,
          cadence: input.cadence,
          status: input.status,
          anchor_on: input.anchorOn,
          amount_cents: input.amountCents,
          transaction_id: input.transactionId,
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    deleteSeriesDecision: (id) =>
      guard(async () => {
        const response = await supabase.from('recurring_series').delete().eq('id', id).select('id')
        return settleChange(response)
      }),

    listAlerts: (limit) =>
      guard(async () => {
        const response = await supabase
          .from('alerts')
          .select(ALERT_COLUMNS)
          .is('dismissed_at', null)
          .order('created_at', { ascending: false })
          .order('id')
          .limit(limit)
        return settle(response, (rows) => rows.map(toAlert))
      }),

    countUnreadAlerts: () =>
      guard(async () => {
        const { count, error } = await supabase
          .from('alerts')
          .select('id', { count: 'exact', head: true })
          .is('read_at', null)
          .is('dismissed_at', null)
        if (error !== null) return fail(mapLedgerError(error))
        return ok(count ?? 0)
      }),

    markAlertsRead: (ids) =>
      guard(async () => {
        if (ids.length === 0) return ok(undefined)
        const { error } = await supabase
          .from('alerts')
          .update({ read_at: new Date().toISOString() })
          .in('id', [...ids].slice(0, ID_BATCH))
          .is('read_at', null)
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    dismissAlert: (id) =>
      guard(async () => {
        const response = await supabase
          .from('alerts')
          .update({ dismissed_at: new Date().toISOString() })
          .eq('id', id)
          .is('dismissed_at', null)
          .select('id')
        return settleChange(response)
      }),

    listMonitors: () =>
      guard(async () => {
        const response = await supabase
          .from('alert_rules')
          .select(MONITOR_COLUMNS)
          .eq('kind', 'builtin')
          .order('created_at')
          .order('id')
        return settle(response, (rows) => rows.map(toMonitor))
      }),

    setMonitorChannel: (id, channel) =>
      guard(async () => {
        const response = await supabase
          .from('alert_rules')
          .update({ channel })
          .eq('id', id)
          .eq('kind', 'builtin')
          .select('id')
        return settleChange(response)
      }),

    setMonitorEnabled: (id, enabled) =>
      guard(async () => {
        const response = await supabase
          .from('alert_rules')
          .update({ enabled })
          .eq('id', id)
          .eq('kind', 'builtin')
          .select('id')
        return settleChange(response)
      }),

    getTelegramLink: () =>
      guard(async () => {
        const { data, error } = await supabase
          .from('telegram_links')
          .select('chat_id, linked_at, quiet_start, quiet_end')
          .maybeSingle()
        if (error !== null) return fail(mapLedgerError(error))
        const linkedAt = data?.chat_id == null ? null : data.linked_at
        const status: TelegramLinkStatus =
          data === null || linkedAt === null
            ? { state: 'unlinked' }
            : {
                state: 'linked',
                linkedAt,
                quietStart: data.quiet_start.slice(0, 5),
                quietEnd: data.quiet_end.slice(0, 5),
              }
        return ok(status)
      }),

    createTelegramLinkToken: () =>
      guard(async () => {
        const { data, error } = await supabase.rpc('create_telegram_link_code')
        if (error !== null) return fail(mapLedgerError(error))
        return TELEGRAM_TOKEN.test(data) ? ok(data) : fail('unknown')
      }),

    unlinkTelegram: () =>
      guard(async () => {
        // Pela função, para o desvínculo ficar no histórico de segurança.
        const { error } = await supabase.rpc('unlink_my_telegram')
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    setTelegramQuietHours: (start, end) =>
      guard(async () => {
        if (!CLOCK.test(start) || !CLOCK.test(end)) return fail('invalid_input')
        // A RLS deixa só a linha da pessoa; o filtro existe porque o PostgREST não atualiza sem filtro.
        const response = await supabase
          .from('telegram_links')
          .update({ quiet_start: start, quiet_end: end })
          .not('chat_id', 'is', null)
          .select('user_id')
        if (response.error !== null) return fail(mapLedgerError(response.error))
        return response.data.length > 0 ? ok(undefined) : fail('not_found')
      }),

    getAiEnabled: (kind = 'ai_processing') =>
      guard(async () => {
        // Registro só de inclusão: vale a linha mais recente (ADR 0019).
        const { data, error } = await supabase
          .from('consents')
          .select('granted')
          .eq('kind', kind)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (error !== null) return fail(mapLedgerError(error))
        return ok(data?.granted === true)
      }),

    setAiEnabled: (enabled, policyVersion, kind = 'ai_processing') =>
      guard(async () => {
        const { error } = await supabase
          .from('consents')
          .insert({ kind, policy_version: policyVersion, granted: enabled })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    interpretWithAi: (task, text) =>
      guard(async () => {
        const response = await supabase.functions.invoke<unknown>('assistant', {
          body: { task, text },
        })
        const error: unknown = response.error
        if (error === null) return ok(response.data)
        if (error instanceof FunctionsHttpError) {
          const res = error.context as globalThis.Response
          const json: unknown = await res.json().catch(() => null)
          return fail(assistantError(json, res.status))
        }
        return fail('network')
      }),

    getPixProfile: () =>
      guard(async () => {
        // Lista explícita: o perfil tem outras colunas que esta tela não usa.
        const response = await supabase
          .from('profiles')
          .select('pix_key, pix_name, pix_city')
          .maybeSingle()
        if (response.error !== null) return fail(mapLedgerError(response.error))
        const row = response.data
        if (row?.pix_key == null || row.pix_name === null || row.pix_city === null) {
          return ok(null)
        }
        return ok({ key: row.pix_key, name: row.pix_name, city: row.pix_city })
      }),

    setPixProfile: (profile) =>
      guard(async () => {
        const { data } = await supabase.auth.getSession()
        const userId = data.session?.user.id
        if (userId === undefined) return fail('session_expired')
        // PATCH com a chave no corpo, nunca na URL (o log do servidor guarda a URL).
        const response = await supabase
          .from('profiles')
          .update({
            pix_key: profile?.key ?? null,
            pix_name: profile?.name ?? null,
            pix_city: profile?.city ?? null,
          })
          .eq('user_id', userId)
          .select('user_id')
        if (response.error !== null) return fail(mapLedgerError(response.error))
        return response.data.length > 0 ? ok(undefined) : fail('not_found')
      }),

    listGoals: () =>
      guard(async () => {
        const response = await supabase
          .from('goals')
          .select('id, name, target_cents, archived_at')
          .order('created_at')
          .order('id')
        return settle(response, (rows) => rows.map(toGoal))
      }),

    createGoal: (name) =>
      guard(async () => {
        const response = await supabase
          .from('goals')
          .insert({ name })
          .select('id, name, target_cents, archived_at')
          .single()
        return settle(response, toGoal)
      }),

    updateGoal: (id, { name, targetCents, archived }) =>
      guard(async () => {
        const response = await supabase
          .from('goals')
          .update({
            ...(name === undefined ? {} : { name }),
            ...(targetCents === undefined ? {} : { target_cents: targetCents }),
            ...(archived === undefined
              ? {}
              : { archived_at: archived ? new Date().toISOString() : null }),
          })
          .eq('id', id)
          .select('id')
        return settleChange(response)
      }),

    listGoalAllocations: () =>
      guard(async () => {
        const response = await supabase
          .from('goal_allocations')
          .select('id, goal_id, month, amount_cents')
          .order('month')
        return settle(response, (rows) => rows.map(toAllocation))
      }),

    getGoalAllocation: (month) =>
      guard(async () => {
        const response = await supabase
          .from('goal_allocations')
          .select('id, goal_id, month, amount_cents')
          .eq('month', monthRange(month).first)
          .maybeSingle()
        if (response.error !== null) return fail(mapLedgerError(response.error))
        try {
          return ok(response.data === null ? null : toAllocation(response.data))
        } catch {
          return fail('unknown')
        }
      }),

    setMonthGoal: (goalId, month, amountCents) =>
      guard(async () => {
        const { error } = await supabase.rpc('set_month_goal', {
          p_goal_id: goalId,
          p_month: monthRange(month).first,
          p_amount_cents: amountCents,
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    deleteGoalAllocation: (id) =>
      guard(async () => {
        const response = await supabase.from('goal_allocations').delete().eq('id', id).select('id')
        return settleChange(response)
      }),

    setBudgets: (month, items) =>
      guard(async () => {
        const { error } = await supabase.rpc('set_budgets', {
          p_month: monthRange(month).first,
          p_items: items.map((i) => ({ categoryId: i.categoryId, plannedCents: i.plannedCents })),
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    getMonthFocus: (month) =>
      guard(async () => {
        const response = await supabase
          .from('alert_rules')
          .select('id, filter')
          .eq('kind', 'custom')
          .eq('filter->>type', 'focus')
          .eq('filter->>month', month)
          .maybeSingle()
        if (response.error !== null) return fail(mapLedgerError(response.error))
        try {
          return ok(response.data === null ? null : toFocus(response.data))
        } catch {
          return fail('unknown')
        }
      }),

    setMonthFocus: (month, categoryId, maxCount) =>
      guard(async () => {
        const { error } = await supabase.rpc('set_month_focus', {
          p_month: monthRange(month).first,
          p_category_id: categoryId,
          p_max_count: maxCount,
        })
        return error === null ? ok(undefined) : fail(mapLedgerError(error))
      }),

    deleteMonthFocus: (id) =>
      guard(async () => {
        const response = await supabase
          .from('alert_rules')
          .delete()
          .eq('id', id)
          .eq('kind', 'custom')
          .select('id')
        return settleChange(response)
      }),
  }
}

/**
 * O código de erro da função assistant ({ error: { code } }) na língua da tela.
 * Sem código, vale o status: o gateway do Supabase recusa o token vencido
 * antes de a função rodar, com outro formato de corpo.
 */
function assistantError(json: unknown, status: number): LedgerErrorCode {
  const code = (json as { error?: { code?: unknown } } | null)?.error?.code
  switch (code) {
    case 'ai_off':
    case 'ai_unavailable':
    case 'rate_limited':
    case 'invalid_input':
      return code
    case 'unauthorized':
      return 'session_expired'
    case 'mfa_required':
      return 'insufficient_aal'
    default:
      return status === 401 ? 'session_expired' : 'unknown'
  }
}

interface ImportResultRow {
  new_import_id: string | null
  inserted_count: number
  existing_count: number
}

/** Lançamentos lidos em páginas (teto do PostgREST) e convertidos. */
async function transactionsInPages(
  page: (from: number, to: number) => PromiseLike<Response<TransactionRow[]>>,
): Promise<LedgerResult<Transaction[]>> {
  const rows = await fetchAllPages(page)
  if (!rows.ok) return rows
  try {
    return ok(rows.value.map(toTransaction))
  } catch {
    return fail('unknown')
  }
}
