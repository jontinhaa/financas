/**
 * Fluxos do painel do mês (ADR 0016): quanto cada lançamento conta como gasto
 * ou como receita.
 *
 * - Transferência (pagamento de fatura, dinheiro entre contas) não conta.
 * - O tipo vem da categoria; sem categoria, do sinal (negativo = gasto).
 * - Num gasto, a parte que alguém vai devolver (reembolso) não conta.
 *   Entrada numa categoria de gasto é estorno e diminui o gasto.
 * - Numa receita, o que quitou um reembolso não conta: é o dinheiro do gasto
 *   voltando, não renda nova.
 */
import { assertCents, sumCents, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'
import type { TransactionKind } from '../ledger/kinds.ts'

/** O mínimo de um lançamento para o painel. */
export interface DashboardRow {
  id: string
  accountId: string
  categoryId: string | null
  /** Negativo = saída, positivo = entrada. */
  amountCents: Cents
  occurredOn: LocalDate
  transferId: string | null
  /** Só o Financin usa (busca por texto, ADR 0023); o painel ignora. */
  description?: string
  /** Descrição como veio no extrato; null = não importado. */
  bankDescription?: string | null
  tagIds?: readonly string[]
}

/** O mínimo de um reembolso para o painel. */
export interface ReimbursementLink {
  /** O gasto de onde saiu o dinheiro que alguém vai devolver. */
  expenseTransactionId: string
  amountCents: Cents
  /** A receita que quitou; null = ainda não recebido ou recebido fora do app. */
  settledTransactionId: string | null
}

/** Um lançamento já traduzido para o painel. */
export interface Flow {
  occurredOn: LocalDate
  accountId: string
  categoryId: string | null
  kind: TransactionKind
  /**
   * Quanto conta no tipo, já sem reembolso. Positivo soma ao gasto (ou à
   * receita); negativo desconta (estorno).
   */
  cents: Cents
}

function sumBy(links: readonly ReimbursementLink[], key: (l: ReimbursementLink) => string | null) {
  const totals = new Map<string, Cents[]>()
  for (const link of links) {
    assertCents(link.amountCents, 'reembolso')
    const id = key(link)
    if (id === null) continue
    const list = totals.get(id)
    if (list === undefined) totals.set(id, [link.amountCents])
    else list.push(link.amountCents)
  }
  return new Map([...totals].map(([id, values]) => [id, sumCents(values)]))
}

/**
 * Traduz os lançamentos em fluxos de gasto e receita. `categoryKinds` dá o
 * tipo de cada categoria (gasto ou receita).
 */
export function toFlows(
  rows: readonly DashboardRow[],
  categoryKinds: ReadonlyMap<string, TransactionKind>,
  reimbursements: readonly ReimbursementLink[] = [],
): Flow[] {
  const owedByExpense = sumBy(reimbursements, (l) => l.expenseTransactionId)
  const settledByIncome = sumBy(reimbursements, (l) => l.settledTransactionId)
  const flows: Flow[] = []
  for (const row of rows) {
    assertCents(row.amountCents)
    if (row.transferId !== null) continue
    const kind =
      (row.categoryId === null ? undefined : categoryKinds.get(row.categoryId)) ??
      (row.amountCents < 0 ? 'expense' : 'income')
    // O dinheiro que só está voltando sai da conta antes do tipo: a parte de
    // uma saída que alguém vai devolver, ou a parte de uma entrada que quitou
    // um reembolso. Vai pelo sinal, não pelo tipo: um Pix de quitação numa
    // categoria de gasto não pode virar estorno e descontar o gasto de novo.
    const neutral =
      row.amountCents < 0
        ? Math.min(owedByExpense.get(row.id) ?? 0, -row.amountCents)
        : Math.min(settledByIncome.get(row.id) ?? 0, row.amountCents)
    const effective =
      row.amountCents < 0
        ? sumCents([row.amountCents, neutral])
        : sumCents([row.amountCents, -neutral])
    // Gasto: a saída (negativa) vira positiva e o estorno, negativo. Receita: como está.
    const cents = kind === 'expense' ? -effective : effective
    if (cents === 0) continue
    flows.push({
      occurredOn: row.occurredOn,
      accountId: row.accountId,
      categoryId: row.categoryId,
      kind,
      cents,
    })
  }
  return flows
}

export interface FlowTotals {
  /** Gasto do período (estornos descontados). */
  spentCents: Cents
  /** Receita do período. */
  incomeCents: Cents
}

export function totalsOf(flows: readonly Flow[]): FlowTotals {
  return {
    spentCents: sumCents(flows.filter((f) => f.kind === 'expense').map((f) => f.cents)),
    incomeCents: sumCents(flows.filter((f) => f.kind === 'income').map((f) => f.cents)),
  }
}

/**
 * Média em centavos inteiros, arredondada para o centavo mais próximo.
 * Lista vazia dá zero.
 */
export function averageCents(values: readonly Cents[]): Cents {
  if (values.length === 0) return 0
  const average = Math.round(sumCents(values) / values.length)
  // -0 vira 0 (Math.round(-0.4) é -0).
  return average === 0 ? 0 : average
}
