/**
 * Próximos dias: o que já tem data para sair ou entrar nas contas que não são
 * cartão. Junta três fontes, cada compromisso uma vez só:
 * - lançamento já registrado com data futura;
 * - fatura que fechou ou está aberta, no dia do vencimento;
 * - conta que volta todo mês ou ano, na data em que costuma vir, quantas vezes
 *   couber no período; entrada que volta (salário) também, se quem chama passar.
 * - conta a pagar cadastrada e ainda não paga (ADR 0048).
 * Conta que cai no cartão não aparece sozinha: ela chega pela fatura.
 */
import type { BillDue } from '../bills/bills.ts'
import { addMonthsClamped } from '../card/cycle.ts'
import type { OpeningDebt, StatementSummary } from '../card/statement.ts'
import { sumCents, type Cents } from '../money.ts'
import { seriesKeyOf, type Series } from '../recurring/series.ts'
import { addDays, type LocalDate } from '../time.ts'

/** Conta que volta e lançamento futuro com a mesma chave, a até tantos dias: é o mesmo. */
export const SAME_BILL_DAYS = 7

export interface ScheduledRow {
  id: string
  accountId: string
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  /** Par da transferência; ausente ou null = lançamento comum. */
  transferId?: string | null
}

export type UpcomingSource = 'scheduled' | 'statement' | 'series' | 'bill'

export interface UpcomingItem {
  key: string
  source: UpcomingSource
  on: LocalDate
  /** Descrição do lançamento, nome do cartão ou nome da conta que volta. */
  label: string
  /** Negativo = sai. */
  amountCents: Cents
  /** Valor ou data estimados pelo histórico. */
  estimated: boolean
  /** De qual conta sai ou em qual entra; sem isto, não se sabe (fatura, conta sem conta). */
  accountId?: string
  /** Só mudou de lugar entre contas da pessoa: não é dinheiro que entrou nem gasto. */
  transfer?: true
  /** Fatura ou conta cadastrada que já venceu: aparece hoje, e o vencimento é este. */
  lateSince?: LocalDate
}

export interface Upcoming {
  items: UpcomingItem[]
  /** Soma do que sai (positiva). */
  outCents: Cents
  /** Soma do que entra. */
  inCents: Cents
}

export function upcoming({
  today,
  until,
  cardAccountIds,
  scheduled,
  statements,
  debts = [],
  series,
  bills = [],
}: {
  today: LocalDate
  /** Último dia incluído. */
  until: LocalDate
  cardAccountIds: ReadonlySet<string>
  scheduled: readonly ScheduledRow[]
  statements: readonly { cardId: string; name: string; statement: StatementSummary }[]
  /** O que falta da dívida que veio no saldo inicial do cartão (openingDebt). */
  debts?: readonly { cardId: string; name: string; debt: OpeningDebt }[]
  /** `income`: a série é de dinheiro que entra (detectIncomeSeries). */
  series: readonly { series: Series; label: string; income?: boolean }[]
  /** Em aberto (openBills). A série ligada a uma conta destas não entra em `series`. */
  bills?: readonly BillDue[]
}): Upcoming {
  const items: UpcomingItem[] = []
  const known: { key: string | null; on: LocalDate }[] = []
  for (const row of scheduled) {
    if (row.occurredOn <= today || row.occurredOn > until || cardAccountIds.has(row.accountId))
      continue
    known.push({ key: seriesKeyOf(row.description), on: row.occurredOn })
    items.push({
      key: row.id,
      source: 'scheduled',
      on: row.occurredOn,
      label: row.description,
      amountCents: row.amountCents,
      estimated: false,
      accountId: row.accountId,
      ...(row.transferId != null && { transfer: true as const }),
    })
  }
  for (const { cardId, name, statement } of statements) {
    if (statement.status === 'future' || statement.remainingCents === 0) continue
    // Vencida e não paga continua devida: aparece hoje.
    const on = statement.dueOn < today ? today : statement.dueOn
    if (on > until) continue
    items.push({
      key: `${cardId}:${statement.month}`,
      source: 'statement',
      on,
      label: name,
      amountCents: -statement.remainingCents,
      estimated: statement.status === 'open',
      ...(statement.dueOn < today && { lateSince: statement.dueOn }),
    })
  }
  for (const { cardId, name, debt } of debts) {
    if (debt.cents === 0 || debt.dueOn > until) continue
    items.push({
      key: `${cardId}:antes`,
      source: 'statement',
      on: debt.dueOn,
      label: name,
      amountCents: -debt.cents,
      estimated: true,
    })
  }
  for (const { bill, dueOn, amountCents, estimated } of bills) {
    if (bill.accountId !== null && cardAccountIds.has(bill.accountId)) continue
    const on = dueOn < today ? today : dueOn
    if (on > until) continue
    items.push({
      key: `conta:${bill.id}:${dueOn}`,
      source: 'bill',
      on,
      label: bill.name,
      amountCents: -amountCents,
      estimated,
      ...(bill.accountId !== null && { accountId: bill.accountId }),
      ...(dueOn < today && { lateSince: dueOn }),
    })
  }
  for (const { series: s, label, income = false } of series) {
    if (cardAccountIds.has(s.last.accountId)) continue
    const stepMonths = s.cadence === 'monthly' ? 1 : 12
    for (let n = 0; ; n++) {
      const due = n === 0 ? s.nextOn : addMonthsClamped(s.last.occurredOn, stepMonths * (n + 1))
      // Conta atrasada poucos dias ainda deve vir (a que parou nem chega aqui:
      // detectSeries). Entrada atrasada não: dinheiro só conta quando aparece.
      if (income && due < today) continue
      const on = due < today ? today : due
      if (on > until) break
      const from = addDays(on, -SAME_BILL_DAYS)
      const to = addDays(on, SAME_BILL_DAYS)
      if (known.some((k) => k.key === s.seriesKey && k.on >= from && k.on <= to)) continue
      items.push({
        key: `${income ? 'entrada' : 'serie'}:${s.seriesKey}${n === 0 ? '' : `:${due}`}`,
        source: 'series',
        on,
        label,
        amountCents: income
          ? s.last.amountCents
          : -(s.variable ? s.typicalCents : s.last.amountCents),
        estimated: true,
        accountId: s.last.accountId,
      })
    }
  }
  items.sort((a, b) => (a.on === b.on ? b.amountCents - a.amountCents : a.on < b.on ? -1 : 1))
  const out = sumCents(items.filter((i) => i.amountCents < 0).map((i) => i.amountCents))
  return {
    items,
    outCents: out === 0 ? 0 : -out,
    inCents: sumCents(items.filter((i) => i.amountCents > 0).map((i) => i.amountCents)),
  }
}
