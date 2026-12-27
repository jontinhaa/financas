/**
 * Histórico inventado para testar painéis e retrospectiva sem banco (regra 9
 * do AGENTS.md: dado real nunca entra no repositório). Determinístico: a
 * mesma data de hoje sempre dá as mesmas linhas.
 *
 * Cobre os casos que já enganaram o app: transferência (pagamento de fatura),
 * estorno, reembolso parcial, compra parcelada com parcela futura, gastinho,
 * juros, assinatura, conta arquivada, subcategoria e lançamento pendente.
 */
import {
  defaultInsightSettings,
  monthOf,
  seriesKeyOf,
  shiftMonth,
  type Cents,
  type InsightAccount,
  type InsightCategory,
  type InsightRow,
  type InsightsInput,
  type LocalDate,
  type ReimbursementLink,
  type YearMonth,
} from '@financas/core'

/** Meses de histórico antes do mês de hoje (mais o próprio mês). */
export const FIXTURE_MONTHS_BACK = 3

const ACCOUNTS: InsightAccount[] = [
  {
    id: 'acc-conta-azul',
    name: 'Conta Azul',
    kind: 'checking',
    openingBalanceCents: 150_000,
    archived: false,
    card: null,
  },
  {
    id: 'acc-cartao-roxo',
    name: 'Cartão Roxo',
    kind: 'credit_card',
    openingBalanceCents: 0,
    archived: false,
    card: { closingDay: 3, dueDay: 10, limitCents: 500_000 },
  },
  {
    id: 'acc-carteira',
    name: 'Carteira',
    kind: 'cash',
    openingBalanceCents: 5_000,
    archived: false,
    card: null,
  },
  {
    id: 'acc-poupanca-antiga',
    name: 'Poupança antiga',
    kind: 'savings',
    openingBalanceCents: 0,
    archived: true,
    card: null,
  },
]

const CATEGORIES: InsightCategory[] = [
  { id: 'cat-salario', name: 'Salário', kind: 'income', parentId: null },
  { id: 'cat-pix-recebido', name: 'Pix recebido', kind: 'income', parentId: null },
  { id: 'cat-mercado', name: 'Mercado', kind: 'expense', parentId: null },
  { id: 'cat-restaurantes', name: 'Restaurantes', kind: 'expense', parentId: null },
  { id: 'cat-delivery', name: 'Delivery', kind: 'expense', parentId: 'cat-restaurantes' },
  { id: 'cat-transporte', name: 'Transporte', kind: 'expense', parentId: null },
  { id: 'cat-assinaturas', name: 'Assinaturas', kind: 'expense', parentId: null },
  { id: 'cat-juros', name: 'Juros e tarifas do cartão', kind: 'expense', parentId: null },
  { id: 'cat-lazer', name: 'Lazer', kind: 'expense', parentId: null },
  { id: 'cat-outros', name: 'Outros gastos', kind: 'expense', parentId: null },
]

const SUBSCRIPTION = 'STREAMFLIX.COM'

function day(month: YearMonth, d: number): LocalDate {
  return `${month}-${String(d).padStart(2, '0')}`
}

interface RowSpec {
  id: string
  accountId: string
  categoryId: string | null
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  transferId?: string
  status?: InsightRow['status']
  installment?: { groupId: string; number: number; count: number }
  imported?: boolean
}

function row(spec: RowSpec): InsightRow {
  return {
    id: spec.id,
    accountId: spec.accountId,
    categoryId: spec.categoryId,
    amountCents: spec.amountCents,
    occurredOn: spec.occurredOn,
    transferId: spec.transferId ?? null,
    description: spec.description,
    bankDescription: spec.imported === true ? spec.description.toUpperCase() : null,
    tagIds: [],
    status: spec.status ?? 'confirmed',
    installmentGroupId: spec.installment?.groupId ?? null,
    installmentNumber: spec.installment?.number ?? null,
    installmentCount: spec.installment?.count ?? null,
  }
}

function monthRows(month: YearMonth, back: number): RowSpec[] {
  const conta = 'acc-conta-azul'
  const cartao = 'acc-cartao-roxo'
  const m = month
  const rows: RowSpec[] = [
    {
      id: `${m}-salario`,
      accountId: conta,
      categoryId: 'cat-salario',
      amountCents: 450_000,
      occurredOn: day(m, 5),
      description: 'Salário',
    },
    // Pagamento de fatura: transferência, nunca conta como gasto.
    {
      id: `${m}-fatura-saida`,
      accountId: conta,
      categoryId: null,
      amountCents: -120_000,
      occurredOn: day(m, 10),
      description: 'Pagamento da fatura',
      transferId: `tr-${m}`,
    },
    {
      id: `${m}-fatura-entrada`,
      accountId: cartao,
      categoryId: null,
      amountCents: 120_000,
      occurredOn: day(m, 10),
      description: 'Pagamento da fatura',
      transferId: `tr-${m}`,
    },
    {
      id: `${m}-assinatura`,
      accountId: cartao,
      categoryId: 'cat-assinaturas',
      amountCents: -5_590,
      occurredOn: day(m, 15),
      description: SUBSCRIPTION,
      imported: true,
    },
    {
      id: `${m}-cinema`,
      accountId: cartao,
      categoryId: 'cat-lazer',
      amountCents: -8_000,
      occurredOn: day(m, 7),
      description: 'Cine Estrela',
      imported: true,
    },
    {
      id: `${m}-feira`,
      accountId: 'acc-carteira',
      categoryId: 'cat-outros',
      amountCents: -2_500,
      occurredOn: day(m, 26),
      description: 'Feira do bairro',
    },
  ]
  for (const d of [2, 9, 16, 23]) {
    rows.push({
      id: `${m}-mercado-${String(d)}`,
      accountId: cartao,
      categoryId: 'cat-mercado',
      amountCents: -(18_000 + back * 350),
      occurredOn: day(m, d),
      description: 'Supermercado Bom Preço',
      imported: true,
    })
  }
  for (const d of [6, 13, 20, 27]) {
    rows.push({
      id: `${m}-restaurante-${String(d)}`,
      accountId: cartao,
      categoryId: 'cat-restaurantes',
      amountCents: -4_500,
      occurredOn: day(m, d),
      description: 'Restaurante Sabor da Terra',
      imported: true,
    })
  }
  for (const d of [8, 22]) {
    rows.push({
      id: `${m}-delivery-${String(d)}`,
      accountId: cartao,
      categoryId: 'cat-delivery',
      amountCents: -3_890,
      occurredOn: day(m, d),
      description: 'Pede Já Delivery',
      imported: true,
    })
  }
  // Gastinhos (até R$ 20).
  for (const d of [3, 11, 19]) {
    rows.push({
      id: `${m}-corrida-${String(d)}`,
      accountId: conta,
      categoryId: 'cat-transporte',
      amountCents: -1_590,
      occurredOn: day(m, d),
      description: 'Corrida Vai Já',
      imported: true,
    })
  }
  if (back === 1) {
    rows.push(
      {
        id: `${m}-iof`,
        accountId: cartao,
        categoryId: 'cat-juros',
        amountCents: -2_345,
        occurredOn: day(m, 12),
        description: 'IOF compra internacional',
        imported: true,
      },
      // Jantar de 120 em que um amigo devolve 60 (reembolso parcial).
      {
        id: `${m}-jantar-dividido`,
        accountId: cartao,
        categoryId: 'cat-restaurantes',
        amountCents: -12_000,
        occurredOn: day(m, 21),
        description: 'Churrascaria Fogo Alto',
        imported: true,
      },
      {
        id: `${m}-amigo-devolveu`,
        accountId: conta,
        categoryId: 'cat-pix-recebido',
        amountCents: 6_000,
        occurredOn: day(m, 25),
        description: 'Pix recebido amigo',
        imported: true,
      },
    )
  }
  if (back === 2) {
    // Estorno: entrada numa categoria de gasto diminui o gasto.
    rows.push({
      id: `${m}-estorno`,
      accountId: cartao,
      categoryId: 'cat-restaurantes',
      amountCents: 4_500,
      occurredOn: day(m, 14),
      description: 'Estorno Restaurante Sabor da Terra',
      imported: true,
    })
  }
  if (back === 0) {
    rows.push({
      id: `${m}-pendente`,
      accountId: conta,
      categoryId: null,
      amountCents: -7_700,
      occurredOn: day(m, 1),
      description: 'Compra a revisar',
      status: 'pending_review',
      imported: true,
    })
  }
  return rows
}

/** Uma TV em 4x no cartão, a primeira parcela 2 meses atrás; a última é futura. */
function installmentRows(firstMonth: YearMonth): RowSpec[] {
  return [0, 1, 2, 3].map((i) => ({
    id: `parcela-tv-${String(i + 1)}`,
    accountId: 'acc-cartao-roxo',
    categoryId: 'cat-outros',
    amountCents: -50_000,
    occurredOn: day(shiftMonth(firstMonth, i), 18),
    description: `Loja Tela Grande ${String(i + 1)}/4`,
    installment: { groupId: 'grp-tv', number: i + 1, count: 4 },
    imported: true,
  }))
}

/**
 * Entrada pronta, inventada, com `today` como hoje. Lançamentos depois de hoje
 * só existem como parcela futura (como no banco).
 */
export function fixtureInsightsInput(today: LocalDate): InsightsInput {
  const current = monthOf(today)
  const specs: RowSpec[] = []
  for (let back = FIXTURE_MONTHS_BACK; back >= 0; back--) {
    const month = shiftMonth(current, -back)
    specs.push(...monthRows(month, back).filter((r) => r.occurredOn <= today))
  }
  specs.push(...installmentRows(shiftMonth(current, -2)))

  const rows = specs
    .map(row)
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id))
  const lastMonth = shiftMonth(current, -1)
  const reimbursements: ReimbursementLink[] = [
    {
      expenseTransactionId: `${lastMonth}-jantar-dividido`,
      amountCents: 6_000,
      settledTransactionId: `${lastMonth}-amigo-devolveu`,
    },
  ]

  return {
    today,
    firstActivity: rows[0]?.occurredOn ?? null,
    rows,
    accounts: ACCOUNTS,
    categories: CATEGORIES,
    reimbursements,
    recurring: [
      {
        seriesKey: seriesKeyOf(SUBSCRIPTION) ?? 'streamflix com',
        cadence: 'monthly',
        status: 'confirmed',
      },
    ],
    settings: defaultInsightSettings(CATEGORIES),
  }
}
