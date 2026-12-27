/**
 * As ferramentas que o Claude enxerga. Cada uma valida a entrada com Zod e
 * deixa toda conta e toda regra com o core (regra 7 do AGENTS.md): o mesmo
 * parser de frase do bot, os mesmos fluxos e tetos do painel.
 *
 * O texto de volta é para o Claude ler e repassar: curto, em pt-BR, com os ids
 * de lançamento (para editar ou excluir) e sem extrato bruto do banco.
 */
import { z } from 'zod'

import {
  addDays,
  balancesByAccount,
  budgetProgress,
  currentMonth,
  effectiveBudgets,
  findRecentTwin,
  incomeBySource,
  isLedgerMonth,
  isLocalDate,
  localClock,
  MIN_TRANSACTION_DATE,
  monthOf,
  monthRange,
  normalizeText,
  parseBRL,
  parseEntryPhrase,
  PHRASE_MAX_LENGTH,
  resolveEntryParts,
  spendingByCategory,
  sumCents,
  toFlows,
  toLocalDate,
  totalsOf,
  transactionInputSchema,
  type AccountKind,
  type DashboardRow,
  type Flow,
  type LocalDate,
  type PhraseContext,
  type PhraseFailure,
  type TransactionInput,
  type TransactionKind,
  type YearMonth,
} from '@financas/core'

import { formatBRL, formatDate, formatMonth, percentOf } from './format.ts'
import {
  type FinancasStore,
  type StoreError,
  type StoreAccount,
  type StoreCategory,
  type StoreTransaction,
} from './store.ts'

z.config(z.locales.ptBR())

export interface ToolContext {
  /** A porta de dados com a sessão da pessoa; lança StoreError('signed_out') sem login. */
  getStore: () => Promise<FinancasStore>
  now: () => Date
}

/** Erro que o Claude deve ler e repassar (entrada errada, item que não existe). */
export class ToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ToolError'
  }
}

export interface ToolAnnotations {
  title: string
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}

export interface Tool {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: ToolAnnotations
  call: (ctx: ToolContext, args: unknown) => Promise<string>
}

interface ToolDefinition<S extends z.ZodType> {
  name: string
  title: string
  description: string
  input: S
  readOnly: boolean
  destructive?: boolean
  run: (ctx: ToolContext, input: z.output<S>) => Promise<string>
}

function describeIssues(error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.map(String).join('.')
    return path === '' ? issue.message : `${path}: ${issue.message}`
  })
  return `Entrada inválida. ${lines.join('; ')}`
}

function defineTool<S extends z.ZodType>(def: ToolDefinition<S>): Tool {
  const schema = z.toJSONSchema(def.input, { io: 'input' }) as Record<string, unknown>
  delete schema.$schema
  return {
    name: def.name,
    title: def.title,
    description: def.description,
    inputSchema: schema,
    annotations: {
      title: def.title,
      readOnlyHint: def.readOnly,
      destructiveHint: def.destructive ?? false,
      idempotentHint: def.readOnly,
      openWorldHint: false,
    },
    call: async (ctx, args) => {
      const parsed = def.input.safeParse(args ?? {})
      if (!parsed.success) throw new ToolError(describeIssues(parsed.error))
      return def.run(ctx, parsed.data)
    },
  }
}

// ---------------------------------------------------------------------------
// Nomes, datas e rótulos
// ---------------------------------------------------------------------------

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: 'conta corrente',
  savings: 'poupança',
  credit_card: 'cartão de crédito',
  cash: 'dinheiro',
  wallet: 'carteira digital',
}

const KIND_LABELS: Record<TransactionKind, string> = { expense: 'gasto', income: 'receita' }

/** Palavras que tiram a categoria ("categoria: nenhuma"). */
const NO_CATEGORY = new Set(['nenhuma', 'sem categoria', 'sem', 'nada'])

type Lookup<T> = { ok: true; item: T } | { ok: false; reason: 'none' | 'many'; options: T[] }

/** Acha pelo nome: igual (sem acento e caixa) primeiro; depois, o único que contém o texto. */
function byName<T extends { name: string }>(items: readonly T[], query: string): Lookup<T> {
  const wanted = normalizeText(query)
  if (wanted === '') return { ok: false, reason: 'none', options: [...items] }
  const exact = items.filter((i) => normalizeText(i.name) === wanted)
  if (exact.length === 1 && exact[0] !== undefined) return { ok: true, item: exact[0] }
  if (exact.length > 1) return { ok: false, reason: 'many', options: exact }
  const partial = items.filter((i) => normalizeText(i.name).includes(wanted))
  if (partial.length === 1 && partial[0] !== undefined) return { ok: true, item: partial[0] }
  return partial.length > 1
    ? { ok: false, reason: 'many', options: partial }
    : { ok: false, reason: 'none', options: [...items] }
}

function namesOf(items: readonly { name: string }[]): string {
  return items.map((i) => i.name).join(', ') || '(nenhuma)'
}

function findAccount(accounts: readonly StoreAccount[], query: string): StoreAccount {
  const found = byName(accounts, query)
  if (found.ok) return found.item
  throw new ToolError(
    found.reason === 'many'
      ? `"${query}" bate com mais de uma conta: ${namesOf(found.options)}. Use o nome completo.`
      : `Não achei a conta "${query}". Contas: ${namesOf(accounts)}.`,
  )
}

/** Categoria ativa do tipo pedido; "nenhuma" devolve null. */
function findCategory(
  categories: readonly StoreCategory[],
  query: string,
  kind: TransactionKind,
): StoreCategory | null {
  if (NO_CATEGORY.has(normalizeText(query))) return null
  const usable = categories.filter((c) => c.archivedAt === null && c.kind === kind)
  const found = byName(usable, query)
  if (found.ok) return found.item
  const labels = found.options.map((c) => categoryLabel(categories, c.id)).join(', ')
  throw new ToolError(
    found.reason === 'many'
      ? `"${query}" bate com mais de uma categoria de ${KIND_LABELS[kind]}: ${labels}. Use o nome completo.`
      : `Não achei a categoria de ${KIND_LABELS[kind]} "${query}". Opções: ${labels || '(nenhuma)'}.`,
  )
}

function categoryLabel(categories: readonly StoreCategory[], id: string | null): string {
  if (id === null) return 'sem categoria'
  const category = categories.find((c) => c.id === id)
  if (category === undefined) return 'categoria removida'
  const parent =
    category.parentId === null ? undefined : categories.find((c) => c.id === category.parentId)
  return parent === undefined ? category.name : `${parent.name} › ${category.name}`
}

/** "2026-12-05" ou "05/12/2026" → "2026-12-05". */
function isoDate(text: string, field: string): LocalDate {
  const value = text.trim()
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value)
  const iso = br ? `${br[3] ?? ''}-${br[2] ?? ''}-${br[1] ?? ''}` : value
  if (!isLocalDate(iso))
    throw new ToolError(`${field}: data inválida. Use AAAA-MM-DD ou DD/MM/AAAA.`)
  if (iso < MIN_TRANSACTION_DATE) throw new ToolError(`${field}: data antes de 2000.`)
  return iso
}

function resolveMonth(ctx: ToolContext, mes: string | undefined): YearMonth {
  if (mes === undefined) return currentMonth(ctx.now())
  if (!isLedgerMonth(mes)) throw new ToolError('mes: use AAAA-MM, a partir de 2000-01.')
  return mes
}

function flagsOf(t: StoreTransaction): string {
  const flags: string[] = []
  if (t.status === 'pending_review') flags.push('pendente de revisão')
  if (t.transferId !== null) flags.push('transferência')
  if (t.installment !== null) flags.push(`parcela ${t.installment.number}/${t.installment.count}`)
  if (t.importId !== null) flags.push('importado do extrato')
  return flags.length === 0 ? '' : ` (${flags.join(', ')})`
}

/** Teto da descrição devolvida ao modelo (o banco guarda até 200). */
const DESCRIPTION_SHOWN_MAX = 120

/**
 * A descrição pode vir de terceiros (extrato importado, mensagem de Pix):
 * vai numa linha só, sem caractere de controle e com tamanho limitado, para
 * não chegar ao modelo como um bloco de texto que pareça instrução.
 */
export function safeDescription(text: string): string {
  const flat = text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return flat.length > DESCRIPTION_SHOWN_MAX ? `${flat.slice(0, DESCRIPTION_SHOWN_MAX - 1)}…` : flat
}

function lineOf(
  t: StoreTransaction,
  accounts: readonly StoreAccount[],
  categories: readonly StoreCategory[],
): string {
  const account = accounts.find((a) => a.id === t.accountId)?.name ?? 'conta removida'
  return [
    formatDate(t.occurredOn),
    safeDescription(t.description),
    formatBRL(t.amountCents),
    account,
    categoryLabel(categories, t.categoryId) + flagsOf(t),
    `id ${t.id}`,
  ].join(' · ')
}

function toDashboardRow(t: StoreTransaction): DashboardRow {
  return {
    id: t.id,
    accountId: t.accountId,
    categoryId: t.categoryId,
    amountCents: t.amountCents,
    occurredOn: t.occurredOn,
    transferId: t.transferId,
  }
}

/** Fluxos do mês pelo core: transferência fora, reembolso descontado (ADR 0016). */
async function monthFlows(store: FinancasStore, month: YearMonth, categories: StoreCategory[]) {
  const { first, nextFirst } = monthRange(month)
  const [transactions, reimbursements] = await Promise.all([
    store.listTransactionsBetween(first, nextFirst),
    store.listReimbursements(),
  ])
  const kinds = new Map(categories.map((c) => [c.id, c.kind]))
  const flows = toFlows(transactions.map(toDashboardRow), kinds, reimbursements)
  const parents = new Map(categories.map((c) => [c.id, c.parentId]))
  return { flows, parents, count: transactions.length }
}

/** Lançamento que o MCP não mexe: transferência e parcela mudam mais de uma linha. */
function assertSingleEntry(t: StoreTransaction, action: string): void {
  if (t.transferId !== null) {
    throw new ToolError(
      `Esse lançamento é parte de uma transferência entre contas. Para ${action}, use o app.`,
    )
  }
  if (t.installment !== null) {
    throw new ToolError(
      `Esse lançamento é uma parcela de compra parcelada. Para ${action}, use o app.`,
    )
  }
}

async function loadTransaction(store: FinancasStore, id: string): Promise<StoreTransaction> {
  const found = await store.getTransaction(id)
  if (found === null) throw new ToolError(`Não achei o lançamento ${id}.`)
  return found
}

const PHRASE_MESSAGES: Record<PhraseFailure, string> = {
  empty: 'A frase está vazia.',
  too_long: `Texto longo demais (até ${PHRASE_MAX_LENGTH} caracteres na frase e 200 na descrição).`,
  no_amount: 'Não achei o valor. Escreva um número, como 32 ou 32,50.',
  ambiguous_amount:
    'Achei mais de um número na frase. Deixe só o valor, ou use os campos descricao e valor.',
  installments: 'Compra parcelada ainda não entra por aqui. Lance pelo app.',
  invalid_date: 'Não entendi a data. Use hoje, ontem, anteontem, dia 5, 05/12 ou 05/12/2026.',
  future_date: 'A data está no futuro. Lançamento com data futura, só pelo app.',
  no_description: 'Faltou dizer o que foi (a descrição).',
  ambiguous_account: 'O nome da conta bate com mais de uma conta. Use o nome mais completo.',
  needs_account: 'Diga em qual conta foi.',
  transfer: 'Isso é dinheiro entre contas da pessoa, não gasto. Transferência, só pelo app.',
  card_payment:
    'Pagamento de fatura é transferência para o cartão, não gasto novo. Registre pelo app, na fatura.',
}

// ---------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------

const monthField = z
  .string()
  .describe('Mês no formato AAAA-MM. Sem ele, o mês atual (fuso de Belém).')
  .optional()

const accountField = z.string().trim().min(1).max(60)
const categoryField = z.string().trim().min(1).max(80)
const amountText = z.string().trim().min(1).max(30)
const kindField = z.enum(['gasto', 'receita'])
const uuid = z.uuid({ error: 'id de lançamento inválido' })

const listInput = z.strictObject({
  mes: monthField,
  de: z.string().describe('Primeiro dia (AAAA-MM-DD). Use com "ate" em vez de "mes".').optional(),
  ate: z.string().describe('Último dia (AAAA-MM-DD). Sem ele, até hoje.').optional(),
  conta: accountField.describe('Nome da conta, como aparece no app.').optional(),
  categoria: categoryField
    .describe('Nome da categoria (inclui as subcategorias). "nenhuma" = sem categoria.')
    .optional(),
  busca: z.string().trim().min(1).max(100).describe('Texto que aparece na descrição.').optional(),
  limite: z.number().int().min(1).max(200).default(50).describe('Quantos mostrar (1 a 200).'),
})

const entryInput = z.strictObject({
  frase: z
    .string()
    .max(PHRASE_MAX_LENGTH)
    .describe('A frase como a pessoa diria: "almoço 32 inter", "recebi 200 pix ontem".')
    .optional(),
  descricao: z.string().trim().min(1).max(200).describe('O que foi. Use com "valor".').optional(),
  valor: amountText.describe('Valor em reais, sem sinal: "32", "32,50", "1.234,56".').optional(),
  tipo: kindField.default('gasto').describe('Gasto ou receita (só com "descricao").'),
  conta: accountField
    .describe('Nome da conta. Pode faltar se a pessoa só tem uma conta ativa.')
    .optional(),
  categoria: categoryField
    .describe('Nome da categoria. Sem ela, o app sugere pela regra aprendida ou pelo nome.')
    .optional(),
  data: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .describe(
      'hoje (padrão), ontem, anteontem, dia 5, 05/12, 05/12/2026 ou AAAA-MM-DD. Sem o ano, vale a vez mais recente que já passou.',
    )
    .optional(),
  repetir_mesmo_assim: z
    .boolean()
    .default(false)
    .describe('true só se a pessoa confirmou que é outro lançamento igual a um recém-feito.'),
})

const editInput = z.strictObject({
  id: uuid,
  descricao: z.string().trim().min(1).max(200).optional(),
  valor: amountText.describe('Novo valor em reais, sem sinal.').optional(),
  tipo: kindField.optional(),
  conta: accountField.optional(),
  categoria: categoryField.describe('Nova categoria; "nenhuma" tira a categoria.').optional(),
  data: z.string().trim().describe('Nova data: AAAA-MM-DD ou DD/MM/AAAA.').optional(),
})

const deleteInput = z.strictObject({
  id: uuid,
  confirmacao: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe(
      'O código que a prévia devolveu. Mande só depois que a pessoa viu o lançamento e disse que pode excluir.',
    )
    .optional(),
})

// ---------------------------------------------------------------------------
// Ferramentas
// ---------------------------------------------------------------------------

const accountsAndCategories = defineTool({
  name: 'contas_e_categorias',
  title: 'Contas e categorias',
  description:
    'Lista as contas ativas com o saldo atual e as categorias de gasto e de receita. Use antes de lançar quando não souber os nomes.',
  input: z.strictObject({}),
  readOnly: true,
  run: async (ctx) => {
    const store = await ctx.getStore()
    const [accounts, categories, amounts] = await Promise.all([
      store.listAccounts(),
      store.listCategories(),
      store.listAmounts(toLocalDate(ctx.now())),
    ])
    const balances = balancesByAccount(accounts, amounts)
    const active = accounts.filter((a) => a.archivedAt === null)
    const lines = ['Contas ativas (saldo atual):']
    if (active.length === 0) lines.push('- nenhuma conta ativa')
    for (const a of active) {
      lines.push(
        `- ${a.name} (${ACCOUNT_KIND_LABELS[a.kind]}): ${formatBRL(balances.get(a.id) ?? 0)}`,
      )
    }
    for (const kind of ['expense', 'income'] as const) {
      lines.push('', `Categorias de ${KIND_LABELS[kind]}:`)
      const usable = categories.filter((c) => c.archivedAt === null && c.kind === kind)
      for (const top of usable.filter((c) => c.parentId === null)) {
        lines.push(`- ${top.name}`)
        for (const sub of usable.filter((c) => c.parentId === top.id)) lines.push(`  - ${sub.name}`)
      }
    }
    return lines.join('\n')
  },
})

const listTransactions = defineTool({
  name: 'listar_lancamentos',
  title: 'Listar lançamentos',
  description:
    'Lista lançamentos de um mês ou de um período, do mais recente ao mais antigo, com filtros por conta, categoria e texto. Cada linha traz o id usado para editar ou excluir.',
  input: listInput,
  readOnly: true,
  run: async (ctx, input) => {
    const today = toLocalDate(ctx.now())
    let first: LocalDate
    let last: LocalDate
    if (input.de !== undefined || input.ate !== undefined) {
      if (input.mes !== undefined) throw new ToolError('Use "mes" ou "de"/"ate", não os dois.')
      last = input.ate === undefined ? today : isoDate(input.ate, 'ate')
      first = input.de === undefined ? `${monthOf(last)}-01` : isoDate(input.de, 'de')
      if (first > last) throw new ToolError('"de" vem depois de "ate".')
    } else {
      const range = monthRange(resolveMonth(ctx, input.mes))
      first = range.first
      last = addDays(range.nextFirst, -1)
    }

    const store = await ctx.getStore()
    const [accounts, categories, transactions] = await Promise.all([
      store.listAccounts(),
      store.listCategories(),
      store.listTransactionsBetween(first, addDays(last, 1)),
    ])

    let selected = transactions
    if (input.conta !== undefined) {
      const account = findAccount(accounts, input.conta)
      selected = selected.filter((t) => t.accountId === account.id)
    }
    if (input.categoria !== undefined) {
      if (NO_CATEGORY.has(normalizeText(input.categoria))) {
        selected = selected.filter((t) => t.categoryId === null)
      } else {
        const found = byName(categories, input.categoria)
        if (!found.ok) {
          throw new ToolError(
            found.reason === 'many'
              ? `"${input.categoria}" bate com mais de uma categoria: ${namesOf(found.options)}.`
              : `Não achei a categoria "${input.categoria}".`,
          )
        }
        const ids = new Set([
          found.item.id,
          ...categories.filter((c) => c.parentId === found.item.id).map((c) => c.id),
        ])
        selected = selected.filter((t) => t.categoryId !== null && ids.has(t.categoryId))
      }
    }
    if (input.busca !== undefined) {
      const needle = normalizeText(input.busca)
      selected = selected.filter(
        (t) =>
          normalizeText(t.description).includes(needle) ||
          normalizeText(t.bankDescription ?? '').includes(needle),
      )
    }

    const period = `de ${formatDate(first)} a ${formatDate(last)}`
    if (selected.length === 0) return `Nenhum lançamento ${period} com esses filtros.`
    const regular = selected.filter((t) => t.transferId === null)
    const income = sumCents(regular.filter((t) => t.amountCents > 0).map((t) => t.amountCents))
    const outgoing = sumCents(regular.filter((t) => t.amountCents < 0).map((t) => t.amountCents))
    const shown = selected.slice(0, input.limite)
    const header =
      shown.length < selected.length
        ? `${selected.length} lançamentos ${period}; mostrando os ${shown.length} mais recentes.`
        : `${selected.length} lançamento${selected.length === 1 ? '' : 's'} ${period}.`
    return [
      header,
      `Entradas ${formatBRL(income)}, saídas ${formatBRL(outgoing)} (sem contar transferências e sem descontar reembolsos).`,
      ...shown.map((t) => `- ${lineOf(t, accounts, categories)}`),
    ].join('\n')
  },
})

const monthSummaryTool = defineTool({
  name: 'resumo_do_mes',
  title: 'Resumo do mês',
  description:
    'Receitas, gastos e saldo do mês, com gasto e receita por categoria, pelas mesmas regras do painel do app (transferência não conta, reembolso descontado).',
  input: z.strictObject({ mes: monthField }),
  readOnly: true,
  run: async (ctx, input) => {
    const month = resolveMonth(ctx, input.mes)
    const store = await ctx.getStore()
    const [categories, pending] = await Promise.all([
      store.listCategories(),
      store.countPendingReview(),
    ])
    const { flows, parents, count } = await monthFlows(store, month, categories)
    const totals = totalsOf(flows)
    const byCategory = spendingByCategory(flows, parents)
    const topLevel = [...byCategory]
      .filter(([id, cents]) => (parents.get(id) ?? null) === null && cents !== 0)
      .sort((a, b) => b[1] - a[1])
    const uncategorized = sumCents(
      flows.filter((f: Flow) => f.kind === 'expense' && f.categoryId === null).map((f) => f.cents),
    )

    const lines = [
      `Resumo de ${formatMonth(month)} (${count} lançamento${count === 1 ? '' : 's'}):`,
      `- Receitas: ${formatBRL(totals.incomeCents)}`,
      `- Gastos: ${formatBRL(totals.spentCents)}`,
      `- Saldo do mês: ${formatBRL(sumCents([totals.incomeCents, -totals.spentCents]))}`,
    ]
    if (topLevel.length > 0 || uncategorized !== 0) {
      lines.push('', 'Gastos por categoria:')
      for (const [id, cents] of topLevel) {
        lines.push(
          `- ${categoryLabel(categories, id)}: ${formatBRL(cents)} (${percentOf(cents, totals.spentCents)}%)`,
        )
      }
      if (uncategorized !== 0) {
        lines.push(
          `- Sem categoria: ${formatBRL(uncategorized)} (${percentOf(uncategorized, totals.spentCents)}%)`,
        )
      }
    }
    const income = incomeBySource(flows, parents)
    if (income.length > 0) {
      lines.push('', 'Receitas por categoria:')
      for (const source of income) {
        lines.push(`- ${categoryLabel(categories, source.categoryId)}: ${formatBRL(source.cents)}`)
      }
    }
    if (pending > 0) {
      lines.push(
        '',
        `${pending} lançamento${pending === 1 ? '' : 's'} esperando revisão no app (já contam aqui).`,
      )
    }
    return lines.join('\n')
  },
})

const LEVEL_LABELS = {
  ok: 'dentro do teto',
  warning: 'perto do teto',
  over: 'passou do teto',
} as const

const budgetTool = defineTool({
  name: 'orcamento_do_mes',
  title: 'Orçamento do mês',
  description:
    'Para cada categoria com teto no mês: o teto, quanto já gastou, quanto falta e se está perto ou acima do teto.',
  input: z.strictObject({ mes: monthField }),
  readOnly: true,
  run: async (ctx, input) => {
    const month = resolveMonth(ctx, input.mes)
    const store = await ctx.getStore()
    const [categories, rows] = await Promise.all([store.listCategories(), store.listBudgets()])
    const budgets = effectiveBudgets(month, rows)
    if (budgets.size === 0) {
      return `Nenhum teto definido para ${formatMonth(month)}. Os tetos se definem no app.`
    }
    const { flows, parents } = await monthFlows(store, month, categories)
    const progress = budgetProgress(budgets, spendingByCategory(flows, parents))
    const left = sumCents(progress.map((p) => p.leftCents))
    return [
      `Orçamento de ${formatMonth(month)}:`,
      ...progress.map((p) => {
        const missing =
          p.leftCents >= 0 ? `falta ${formatBRL(p.leftCents)}` : `passou ${formatBRL(-p.leftCents)}`
        return `- ${categoryLabel(categories, p.categoryId)}: teto ${formatBRL(p.plannedCents)}, gasto ${formatBRL(p.spentCents)}, ${missing} (${p.percent}%, ${LEVEL_LABELS[p.level]})`
      }),
      `Somando os tetos: ${left >= 0 ? `falta ${formatBRL(left)}` : `passou ${formatBRL(-left)}`}.`,
    ].join('\n')
  },
})

const createEntry = defineTool({
  name: 'lancar',
  title: 'Lançar gasto ou receita',
  description:
    'Grava um gasto ou uma receita, pelas mesmas regras do bot e do app. Mande a "frase" como a pessoa disse ("almoço 32 inter") ou os campos "descricao" e "valor". Devolve o lançamento gravado com o id. Não lança compra parcelada nem data futura.',
  input: entryInput,
  readOnly: false,
  run: async (ctx, input) => {
    const usesFields = input.descricao !== undefined || input.valor !== undefined
    if (input.frase !== undefined && usesFields) {
      throw new ToolError('Use "frase" ou "descricao" e "valor", não os dois.')
    }
    if (input.frase === undefined && (input.descricao === undefined || input.valor === undefined)) {
      throw new ToolError('Mande a "frase", ou então "descricao" e "valor".')
    }
    if (input.frase !== undefined && (input.conta !== undefined || input.data !== undefined)) {
      throw new ToolError('Com "frase", a conta e a data vão dentro da própria frase.')
    }

    const store = await ctx.getStore()
    const [accounts, categories, rules] = await Promise.all([
      store.listAccounts(),
      store.listCategories(),
      store.listRules(),
    ])
    const active = accounts.filter((a) => a.archivedAt === null)
    const now = ctx.now()
    const context: PhraseContext = {
      today: toLocalDate(now),
      accounts: active,
      categories,
      rules,
      fallbackAccountId: active.length === 1 ? (active[0]?.id ?? null) : null,
    }
    const dateHint =
      input.data === undefined
        ? null
        : /^\d{4}-\d{2}-\d{2}$/.test(input.data)
          ? formatDate(input.data)
          : input.data
    const result =
      input.frase !== undefined
        ? parseEntryPhrase(input.frase, context)
        : resolveEntryParts(
            {
              kind: input.tipo === 'receita' ? 'income' : 'expense',
              amountText: input.valor ?? '',
              description: input.descricao ?? '',
              accountHint: input.conta ?? null,
              dateHint,
            },
            context,
          )
    if (!result.ok) {
      const needsList = result.reason === 'needs_account' || result.reason === 'ambiguous_account'
      throw new ToolError(
        PHRASE_MESSAGES[result.reason] + (needsList ? ` Contas ativas: ${namesOf(active)}.` : ''),
      )
    }

    const entry = result.entry
    let categoryId = entry.categoryId
    if (input.categoria !== undefined) {
      categoryId = findCategory(categories, input.categoria, entry.kind)?.id ?? null
    }
    const parsed = transactionInputSchema.safeParse({
      accountId: entry.accountId,
      categoryId,
      amountCents: entry.amountCents,
      occurredOn: entry.occurredOn,
      description: entry.description,
    })
    if (!parsed.success) throw new ToolError(describeIssues(parsed.error))
    const values: TransactionInput = parsed.data

    const sameDay = await store.listTransactionsBetween(
      values.occurredOn,
      addDays(values.occurredOn, 1),
    )
    const recent = findRecentTwin(sameDay, values, now)
    // Menos de 2 minutos é a mesma chamada repetida (a resposta se perdeu na
    // rede): não grava outro, nem com repetir_mesmo_assim.
    if (recent.kind === 'already_saved') {
      const at = localClock(new Date(recent.twin.createdAt)).time
      throw new ToolError(
        `Já está lançado, às ${at}: ${lineOf(recent.twin, accounts, categories)}. Não lance de novo.`,
      )
    }
    if (recent.kind === 'likely_repeat' && !input.repetir_mesmo_assim) {
      throw new ToolError(
        `Parece repetido: um lançamento igual foi gravado há poucos minutos (${lineOf(recent.twin, accounts, categories)}). Se for mesmo outro, chame de novo com repetir_mesmo_assim: true.`,
      )
    }

    const created = await store.createTransaction(values)
    const guessed =
      input.categoria === undefined && categoryId !== null ? ' (categoria sugerida pelo app)' : ''
    return `Lançado: ${KIND_LABELS[entry.kind]} · ${lineOf(created, accounts, categories)}${guessed}.`
  },
})

const editEntry = defineTool({
  name: 'editar_lancamento',
  title: 'Editar lançamento',
  description:
    'Muda descrição, valor, tipo, conta, categoria ou data de um lançamento pelo id (o id vem de listar_lancamentos ou de lancar). Transferências e parcelas só pelo app; num lançamento importado do extrato, só descrição e categoria.',
  input: editInput,
  readOnly: false,
  run: async (ctx, input) => {
    const changes = [
      input.descricao,
      input.valor,
      input.tipo,
      input.conta,
      input.categoria,
      input.data,
    ]
    if (changes.every((c) => c === undefined)) throw new ToolError('Diga o que mudar.')

    const store = await ctx.getStore()
    const [accounts, categories, current] = await Promise.all([
      store.listAccounts(),
      store.listCategories(),
      loadTransaction(store, input.id),
    ])
    assertSingleEntry(current, 'editar')
    if (
      current.importId !== null &&
      (input.valor !== undefined ||
        input.tipo !== undefined ||
        input.conta !== undefined ||
        input.data !== undefined)
    ) {
      throw new ToolError(
        'Esse lançamento veio do extrato do banco: aqui só dá para mudar descrição e categoria. O resto, pelo app.',
      )
    }

    let absolute = Math.abs(current.amountCents)
    if (input.valor !== undefined) {
      const cents = parseBRL(input.valor.replace(/^r\$\s*/i, ''))
      if (cents === null || cents === 0)
        throw new ToolError('valor: use um número, como 32 ou 32,50.')
      absolute = Math.abs(cents)
    }
    const currentKind: TransactionKind = current.amountCents < 0 ? 'expense' : 'income'
    const kind: TransactionKind =
      input.tipo === undefined ? currentKind : input.tipo === 'receita' ? 'income' : 'expense'

    let categoryId = current.categoryId
    let note = ''
    if (input.categoria !== undefined) {
      categoryId = findCategory(categories, input.categoria, kind)?.id ?? null
    } else if (kind !== currentKind && categoryId !== null) {
      const category = categories.find((c) => c.id === categoryId)
      if (category !== undefined && category.kind !== kind) {
        categoryId = null
        note = ' A categoria antiga era do outro tipo e saiu.'
      }
    }

    const occurredOn = input.data === undefined ? current.occurredOn : isoDate(input.data, 'data')
    if (occurredOn > toLocalDate(ctx.now())) throw new ToolError(PHRASE_MESSAGES.future_date)

    const parsed = transactionInputSchema.safeParse({
      accountId:
        input.conta === undefined
          ? current.accountId
          : findAccount(
              accounts.filter((a) => a.archivedAt === null),
              input.conta,
            ).id,
      categoryId,
      amountCents: kind === 'expense' ? -absolute : absolute,
      occurredOn,
      description: input.descricao ?? current.description,
    })
    if (!parsed.success) throw new ToolError(describeIssues(parsed.error))

    const updated = await store.updateTransaction(current.id, parsed.data)
    if (!updated) throw new ToolError(`Não achei o lançamento ${current.id}.`)
    const after: StoreTransaction = {
      ...current,
      ...parsed.data,
    }
    return (
      [
        'Lançamento alterado.',
        `Antes: ${lineOf(current, accounts, categories)}`,
        `Agora: ${lineOf(after, accounts, categories)}`,
      ].join('\n') + note
    )
  },
})

const deleteEntry = defineTool({
  name: 'excluir_lancamento',
  title: 'Excluir lançamento',
  description:
    'Exclui um lançamento pelo id, em dois passos. Sem "confirmacao" só mostra o que seria excluído e devolve um código: mostre à pessoa e, só depois que ela disser que pode, chame de novo com o código em "confirmacao". O código vale 5 minutos e uma vez só. Não dá para desfazer. Transferências e parcelas só pelo app.',
  input: deleteInput,
  readOnly: false,
  destructive: true,
  run: async (ctx, input) => {
    const store = await ctx.getStore()
    const [accounts, categories, current] = await Promise.all([
      store.listAccounts(),
      store.listCategories(),
      loadTransaction(store, input.id),
    ])
    assertSingleEntry(current, 'excluir')
    const line = lineOf(current, accounts, categories)
    if (input.confirmacao === undefined) {
      // O código fica no banco (só o hash): o modelo não exclui numa chamada
      // só, nem inventando o código, nem no remoto, que não guarda estado.
      const token = await store.previewDelete(current.id)
      if (token === null) throw new ToolError(`Não achei o lançamento ${current.id}.`)
      return [
        `Nada foi excluído ainda. Este é o lançamento: ${line}.`,
        `Mostre à pessoa. Se ela disser que pode excluir, chame de novo com confirmacao: "${token}" (vale 5 minutos, uma vez só). Não tem como desfazer.`,
      ].join('\n')
    }
    const outcome = await store.confirmDelete(current.id, input.confirmacao)
    if (outcome === 'expired') {
      throw new ToolError(
        'Esse código de confirmação não vale (venceu, já foi usado ou é de outro lançamento). Chame sem confirmacao para ver o lançamento de novo, mostre à pessoa e só exclua depois do sim dela.',
      )
    }
    if (outcome === 'not_found') throw new ToolError(`Não achei o lançamento ${current.id}.`)
    return `Excluído: ${line}.`
  },
})

export const TOOLS: readonly Tool[] = [
  accountsAndCategories,
  listTransactions,
  monthSummaryTool,
  budgetTool,
  createEntry,
  editEntry,
  deleteEntry,
]

/**
 * Onde o MCP roda: no PC (stdio, sessão do `pnpm mcp:entrar`) ou na nuvem
 * (função mcp, conector do Claude com OAuth). Muda só o que a pessoa faz para
 * reconectar.
 */
export type Transport = 'stdio' | 'http'

/** Texto em pt-BR para os erros esperados do banco e da sessão. */
export function storeErrorMessage(error: StoreError, transport: Transport = 'stdio'): string {
  switch (error.code) {
    case 'network':
      return transport === 'stdio'
        ? 'Não consegui falar com o Supabase. Confira a internet e tente de novo.'
        : 'O servidor do Fin4n não conseguiu falar com o banco. Tente de novo em instantes.'
    case 'signed_out':
      return transport === 'stdio'
        ? 'O MCP não está conectado à conta (ou a sessão venceu). No terminal, na pasta do projeto, rode: pnpm mcp:entrar'
        : 'A conexão com o Fin4n venceu ou foi cortada. Reconecte o conector do Fin4n nas configurações do Claude.'
    case 'not_allowed':
      return transport === 'stdio'
        ? 'O banco recusou: a sessão precisa estar com o segundo fator (2FA). Rode pnpm mcp:entrar de novo.'
        : 'O banco recusou: o acesso do Claude ao Fin4n foi cortado. Para voltar, reconecte o conector nas configurações do Claude e aprove de novo no app.'
    case 'rate_limited':
      return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'
    case 'invalid':
      return 'O banco recusou os dados (algum campo fora da regra, ou o lançamento está ligado a um reembolso).'
    case 'unknown':
      return 'Algo deu errado no banco. Tente de novo; se continuar, use o app.'
  }
}
