/**
 * Situação das faturas e limite do cartão (ADR 0015), calculados a partir
 * dos lançamentos da conta cartão.
 *
 * - Compra é negativa e estorno é positivo; o total da fatura é o que se
 *   deve (compras menos estornos).
 * - Pagamento é a perna de transferência que entra no cartão. Os pagamentos
 *   quitam as faturas da mais antiga para a mais nova. Saldo inicial negativo
 *   é dívida de antes do app e é quitado primeiro.
 */
import { sumCents, type Cents } from '../money.ts'
import type { YearMonth } from '../ledger/month.ts'
import type { LocalDate } from '../time.ts'
import { statementOf, statementPeriod, type CardCycle, type StatementPeriod } from './cycle.ts'

/** O mínimo de um lançamento da conta cartão para calcular a fatura. */
export interface CardEntry {
  occurredOn: LocalDate
  amountCents: Cents
  transferId: string | null
}

/**
 * - future: o período ainda não começou (parcelas futuras).
 * - open: o período inclui hoje.
 * - closed: fechou, ainda não venceu e falta pagar.
 * - paid: fechou e não falta nada.
 * - overdue: venceu e falta pagar.
 */
export type StatementStatus = 'future' | 'open' | 'closed' | 'paid' | 'overdue'

export interface StatementSummary extends StatementPeriod {
  /** Compras menos estornos. Positivo = a pagar; negativo = crédito. */
  totalCents: Cents
  /** Quanto dos pagamentos ficou com esta fatura. */
  paidCents: Cents
  /** O que falta pagar (zero ou mais). */
  remainingCents: Cents
  status: StatementStatus
}

/** Pagamento de fatura: transferência que entra no cartão. */
export function isCardPayment(entry: CardEntry): boolean {
  return entry.transferId !== null && entry.amountCents > 0
}

function statusOf(
  period: StatementPeriod,
  remainingCents: Cents,
  today: LocalDate,
): StatementStatus {
  if (today < period.opensOn) return 'future'
  if (today < period.closesOn) return 'open'
  if (remainingCents === 0) return 'paid'
  return today > period.dueOn ? 'overdue' : 'closed'
}

export interface CardStatementInput {
  /** Todos os lançamentos da conta cartão. */
  entries: readonly CardEntry[]
  cycle: CardCycle
  /** Saldo inicial da conta cartão (negativo = dívida de antes do app). */
  openingBalanceCents: Cents
  /** Hoje, em Belém. */
  today: LocalDate
}

/**
 * Todas as faturas que têm lançamento, da mais antiga para a mais nova, com
 * o que cada uma recebeu dos pagamentos.
 */
export function cardStatements({
  entries,
  cycle,
  openingBalanceCents,
  today,
}: CardStatementInput): StatementSummary[] {
  const charges = new Map<YearMonth, Cents[]>()
  const payments: Cents[] = []
  for (const entry of entries) {
    if (isCardPayment(entry)) {
      payments.push(entry.amountCents)
      continue
    }
    const month = statementOf(entry.occurredOn, cycle).month
    const list = charges.get(month)
    if (list === undefined) charges.set(month, [entry.amountCents])
    else list.push(entry.amountCents)
  }

  // Dinheiro disponível para quitar: pagamentos + saldo inicial (negativo =
  // dívida anterior, que come primeiro).
  let pool = sumCents([...payments, openingBalanceCents])
  return [...charges.keys()].sort().map((month) => {
    const period = statementPeriod(month, cycle)
    const total = -sumCents(charges.get(month) ?? [])
    const totalCents = total === 0 ? 0 : total
    let paidCents = 0
    if (totalCents > 0) {
      paidCents = Math.min(Math.max(pool, 0), totalCents)
      pool -= paidCents
    } else {
      // Fatura com crédito (estorno maior que as compras) ajuda as seguintes.
      pool -= totalCents
    }
    const remainingCents = Math.max(totalCents - paidCents, 0)
    return {
      ...period,
      totalCents,
      paidCents,
      remainingCents,
      status: statusOf(period, remainingCents, today),
    }
  })
}

/** A fatura de um mês qualquer, mesmo sem lançamento (vem zerada). */
export function statementFor(month: YearMonth, input: CardStatementInput): StatementSummary {
  const found = cardStatements(input).find((s) => s.month === month)
  if (found !== undefined) return found
  const period = statementPeriod(month, input.cycle)
  return {
    ...period,
    totalCents: 0,
    paidCents: 0,
    remainingCents: 0,
    status: statusOf(period, 0, input.today),
  }
}

/**
 * A fatura que importa hoje: a mais antiga já fechada que falta pagar
 * (vencida ou não); sem nenhuma, a que está aberta.
 */
export function currentStatement(input: CardStatementInput): StatementSummary {
  const unpaid = cardStatements(input).find((s) => s.status === 'closed' || s.status === 'overdue')
  return unpaid ?? statementFor(statementOf(input.today, input.cycle).month, input)
}

export interface CardLimit {
  /** O que está devido no cartão, parcelas futuras incluídas. */
  usedCents: Cents
  /** Limite menos o usado. Negativo = limite estourado. */
  availableCents: Cents
}

/** Limite usado e disponível a partir do saldo da conta cartão (negativo = dívida). */
export function cardLimit(limitCents: Cents, balanceCents: Cents): CardLimit {
  const usedCents = balanceCents < 0 ? -balanceCents : 0
  return { usedCents, availableCents: sumCents([limitCents, -usedCents]) }
}
