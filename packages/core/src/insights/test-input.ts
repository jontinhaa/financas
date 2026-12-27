/**
 * Entrada inventada para os testes dos painéis. Nada aqui é dado real.
 */
import type { MonthCommitments } from '../dashboard/commitments.ts'
import type { ReimbursementLink } from '../dashboard/flows.ts'
import type { Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'
import {
  defaultInsightSettings,
  type InsightAccount,
  type InsightCategory,
  type InsightRow,
  type InsightsInput,
  type RecurringDecision,
} from './input.ts'

export const ACC = {
  bank: 'acc-banco',
  savings: 'acc-poupanca',
  old: 'acc-arquivada',
  card: 'acc-cartao',
} as const

export const CAT = {
  food: 'cat-alimentacao',
  market: 'cat-mercado', // filha de Alimentação
  transport: 'cat-transporte',
  fun: 'cat-lazer',
  subs: 'cat-assinaturas',
  fees: 'cat-juros',
  health: 'cat-saude',
  salary: 'cat-salario',
  extra: 'cat-renda-extra',
} as const

export const ACCOUNTS: InsightAccount[] = [
  {
    id: ACC.bank,
    name: 'Banco',
    kind: 'checking',
    openingBalanceCents: 100_000,
    archived: false,
    card: null,
  },
  {
    id: ACC.savings,
    name: 'Poupança',
    kind: 'savings',
    openingBalanceCents: 50_000,
    archived: false,
    card: null,
  },
  {
    id: ACC.old,
    name: 'Conta antiga',
    kind: 'checking',
    openingBalanceCents: 7_000,
    archived: true,
    card: null,
  },
  {
    id: ACC.card,
    name: 'Cartão',
    kind: 'credit_card',
    openingBalanceCents: 0,
    archived: false,
    card: { closingDay: 25, dueDay: 1, limitCents: 500_000 },
  },
]

export const CATEGORIES: InsightCategory[] = [
  { id: CAT.food, name: 'Alimentação', kind: 'expense', parentId: null },
  { id: CAT.market, name: 'Mercado', kind: 'expense', parentId: CAT.food },
  { id: CAT.transport, name: 'Transporte', kind: 'expense', parentId: null },
  { id: CAT.fun, name: 'Lazer', kind: 'expense', parentId: null },
  { id: CAT.subs, name: 'Assinaturas', kind: 'expense', parentId: null },
  { id: CAT.fees, name: 'Juros e tarifas do cartão', kind: 'expense', parentId: null },
  { id: CAT.health, name: 'Saúde', kind: 'expense', parentId: null },
  { id: CAT.salary, name: 'Salário', kind: 'income', parentId: null },
  { id: CAT.extra, name: 'Renda extra', kind: 'income', parentId: null },
]

let counter = 0

/** Um lançamento: valor com sinal (negativo = saída), banco por padrão. */
export function row(
  occurredOn: LocalDate,
  amountCents: Cents,
  extra: Partial<InsightRow> = {},
): InsightRow {
  counter += 1
  return {
    id: extra.id ?? `t${String(counter).padStart(6, '0')}`,
    accountId: ACC.bank,
    categoryId: amountCents < 0 ? CAT.food : CAT.extra,
    amountCents,
    occurredOn,
    transferId: null,
    description: 'LANCAMENTO',
    // Parcela de teste vem do banco, salvo quando o teste diz que foi à mão.
    bankDescription: extra.installmentGroupId == null ? null : 'LANCAMENTO',
    status: 'confirmed',
    installmentGroupId: null,
    installmentNumber: null,
    installmentCount: null,
    ...extra,
  }
}

/** As duas pernas de uma transferência (pagamento de fatura, se `to` é o cartão). */
export function transfer(
  occurredOn: LocalDate,
  cents: Cents,
  from: string,
  to: string,
  id: string,
): InsightRow[] {
  return [
    row(occurredOn, -cents, { accountId: from, transferId: id, categoryId: null }),
    row(occurredOn, cents, { accountId: to, transferId: id, categoryId: null }),
  ]
}

export function makeInput(
  today: LocalDate,
  rows: readonly InsightRow[],
  extra: {
    reimbursements?: ReimbursementLink[]
    recurring?: RecurringDecision[]
    accounts?: InsightAccount[]
    commitments?: MonthCommitments
  } = {},
): InsightsInput {
  const first = rows.reduce<LocalDate | null>(
    (min, r) => (min === null || r.occurredOn < min ? r.occurredOn : min),
    null,
  )
  return {
    today,
    firstActivity: first,
    rows,
    accounts: extra.accounts ?? ACCOUNTS,
    categories: CATEGORIES,
    reimbursements: extra.reimbursements ?? [],
    recurring: extra.recurring ?? [],
    settings: defaultInsightSettings(CATEGORIES),
    ...(extra.commitments !== undefined && { commitments: extra.commitments }),
  }
}
