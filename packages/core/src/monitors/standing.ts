/**
 * O aviso ainda vale? (ADR 0053). O payload guarda os números da hora em que o
 * vigia viu; depois a pessoa apaga um lançamento, troca a categoria ou muda o
 * teto. Ao mostrar, teto e foco são contados de novo com os lançamentos de
 * agora, pelas mesmas funções do Orçamento, e o aviso que não vale mais diz isso.
 * Aviso de um momento que passou (quinzena, fechamento) é registro: fica como está.
 */
import { budgetProgress, effectiveBudgets, spendingByCategory } from '../dashboard/budget.ts'
import type { BudgetRow } from '../dashboard/budget.ts'
import { expenseCountByCategory } from '../dashboard/closing.ts'
import { toFlows, type DashboardRow, type ReimbursementLink } from '../dashboard/flows.ts'
import { monthOf, type YearMonth } from '../ledger/month.ts'
import type { LocalDate } from '../time.ts'
import { monthName, type RenderContext } from './catalog.ts'
import { monitorContext, type MonitorContext } from './context.ts'
import { daysLeftInMonth } from './monthFocus.ts'
import type { AlertPayload, BudgetThresholdPayload, MonthFocusPayload } from './payload.ts'
import type { MonitorCategory } from './types.ts'
import { UNUSUAL_MULTIPLIER } from './unusualSpend.ts'

export interface StandingInput {
  today: LocalDate
  categories: readonly MonitorCategory[]
  /** Lançamentos dos meses de alertMonths, inteiros. */
  transactions: readonly DashboardRow[]
  budgets: readonly BudgetRow[]
  reimbursements: readonly ReimbursementLink[]
  /** Os lançamentos que os avisos citam e que ainda existem, pelo id. */
  cited: ReadonlyMap<string, DashboardRow>
  /** Desejos que ainda esperam uma decisão. */
  openWishes: ReadonlySet<string>
}

export type AlertStanding =
  /** Vale; o payload pode ter números novos. */
  | { stands: true; payload: AlertPayload }
  /** Não vale mais, e por quê. */
  | { stands: false; title: string; body: string }

/** Os meses que precisam ser lidos para conferir estes avisos. */
export function alertMonths(payloads: readonly AlertPayload[]): YearMonth[] {
  const months = payloads.flatMap((p) =>
    p.type === 'budget_threshold' || p.type === 'month_focus' ? [p.month] : [],
  )
  return [...new Set(months)].sort()
}

export function alertStanding(
  input: StandingInput,
): (payload: AlertPayload, ctx: RenderContext) => AlertStanding {
  const context = monitorContext(input)
  return (payload, ctx) => {
    switch (payload.type) {
      case 'budget_threshold':
        return budgetStanding(payload, input, context, ctx)
      case 'month_focus':
        return focusStanding(payload, input, context, ctx)
      case 'duplicate_charge': {
        const cited = payload.transactions.map((t) => input.cited.get(t.id))
        if (cited.some((t) => t === undefined)) return MISSING
        const same = cited.every((t) => t?.amountCents === -payload.amountCents)
        return same ? { stands: true, payload } : CHANGED
      }
      case 'unusual_spend': {
        const cited = input.cited.get(payload.transactionId)
        if (cited === undefined) return MISSING
        // A parte que alguém vai devolver pode ter sido anotada depois do aviso.
        const [flow] = toFlows([cited], context.kinds, input.reimbursements)
        const amountCents = flow?.kind === 'expense' ? flow.cents : 0
        const still =
          cited.categoryId === payload.categoryId &&
          amountCents > payload.typicalCents * UNUSUAL_MULTIPLIER
        return still ? { stands: true, payload: { ...payload, amountCents } } : CHANGED
      }
      case 'fee_spotted': {
        const cited = input.cited.get(payload.transactionId)
        if (cited === undefined) return MISSING
        return cited.amountCents === -payload.amountCents ? { stands: true, payload } : CHANGED
      }
      case 'wish_check':
        return input.openWishes.has(payload.wishId)
          ? { stands: true, payload }
          : {
              stands: false,
              title: 'Compra já decidida',
              body: `${ctx.wishLabel?.(payload.wishId) ?? 'Esta compra'} não espera mais a sua resposta.`,
            }
      case 'trends':
      case 'monthly_close':
      case 'recurring_change':
      case 'annual_bill':
        return { stands: true, payload }
    }
  }
}

// O lançamento novo pode ainda não ter chegado na cópia deste aparelho: não dá
// para afirmar que foi apagado.
const MISSING: AlertStanding = {
  stands: false,
  title: 'Este aviso pode não valer mais',
  body: 'Não achei o lançamento que ele cita: foi apagado ou ainda não chegou aqui.',
}
const CHANGED: AlertStanding = {
  stands: false,
  title: 'Este aviso não vale mais',
  body: 'O lançamento que ele cita mudou de valor ou de categoria depois.',
}

function budgetStanding(
  payload: BudgetThresholdPayload,
  input: StandingInput,
  context: MonitorContext,
  ctx: RenderContext,
): AlertStanding {
  const { month, categoryId } = payload
  const name = ctx.categoryName(categoryId)
  const spent = spendingByCategory(context.byMonth.get(month) ?? [], context.parents)
  const now = budgetProgress(effectiveBudgets(month, input.budgets), spent).find(
    (b) => b.categoryId === categoryId,
  )
  if (now === undefined) {
    return {
      stands: false,
      title: `${name} não tem mais teto`,
      body: `O aviso era do teto de ${ctx.money(payload.plannedCents)}.`,
    }
  }
  const numbers = `${ctx.money(now.spentCents)} de ${ctx.money(now.plannedCents)}`
  if (month < monthOf(input.today)) {
    return {
      stands: false,
      title: `${name} fechou ${monthName(month)} em ${String(now.percent)}% do teto`,
      body: `Foram ${numbers}. O mês já acabou.`,
    }
  }
  if (now.level === 'ok') {
    return {
      stands: false,
      title: `${name} está com folga no teto`,
      body: `Agora são ${numbers}. Quando o aviso saiu, eram ${ctx.money(payload.spentCents)} de ${ctx.money(payload.plannedCents)}.`,
    }
  }
  return {
    stands: true,
    payload: {
      ...payload,
      level: now.level === 'over' ? 100 : 80,
      plannedCents: now.plannedCents,
      spentCents: now.spentCents,
    },
  }
}

function focusStanding(
  payload: MonthFocusPayload,
  input: StandingInput,
  context: MonitorContext,
  ctx: RenderContext,
): AlertStanding {
  const { month, categoryId, maxCount } = payload
  const name = ctx.categoryName(categoryId)
  const upTo = <T extends { occurredOn: LocalDate }>(list: readonly T[]) =>
    list.filter((t) => monthOf(t.occurredOn) === month && t.occurredOn <= input.today)
  const count =
    expenseCountByCategory(upTo(input.transactions), context.parents).get(categoryId) ?? 0
  const times = `${String(count)} ${count === 1 ? 'vez' : 'vezes'}, e o combinado era até ${String(maxCount)}`
  if (month < monthOf(input.today)) {
    return {
      stands: false,
      title: `O foco de ${monthName(month)} acabou`,
      body: `${name} foi ${times}.`,
    }
  }
  if (count < maxCount) {
    return {
      stands: false,
      title: `${name} voltou para o combinado`,
      body: `Agora: ${times}.`,
    }
  }
  const spent = spendingByCategory(upTo(context.byMonth.get(month) ?? []), context.parents)
  return {
    stands: true,
    payload: {
      ...payload,
      count,
      spentCents: Math.max(0, spent.get(categoryId) ?? 0),
      stage: count === maxCount ? 'at' : 'over',
      daysLeft: daysLeftInMonth(input.today),
    },
  }
}
