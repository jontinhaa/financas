/**
 * O próximo passo: uma ação só, a mais importante de agora. A ordem é fixa e
 * segue o prejuízo de deixar para depois. Sem nada a fazer, diz isso; não
 * inventa tarefa.
 */
import type { UpcomingItem } from '../dashboard/upcoming.ts'
import type { YearMonth } from '../ledger/month.ts'
import type { Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'
import type { FreeMoney } from './freeMoney.ts'

/** Conta que sai em até tantos dias pede atenção. */
export const DUE_SOON_DAYS = 2

export type NextStep =
  | { code: 'refused_entries'; count: number }
  | { code: 'overdue_card'; accountId: string; name: string; cents: Cents; dueOn: LocalDate }
  | { code: 'short'; on: LocalDate; missingCents: Cents }
  | { code: 'due_soon'; item: UpcomingItem }
  | { code: 'review'; count: number }
  | { code: 'close_month'; month: YearMonth }
  | { code: 'plan_ready'; planId: string; title: string }
  | { code: 'set_aside'; planId: string; title: string; cents: Cents }
  | { code: 'all_good' }

export interface NextStepInput {
  today: LocalDate
  refusedEntries: number
  overdue: readonly { accountId: string; name: string; cents: Cents; dueOn: LocalDate }[]
  free: FreeMoney | null
  pendingReview: number
  /** Mês que acabou e ainda não teve o fechamento; null = nada a fechar. */
  monthToClose: YearMonth | null
  /** Primeiro da fila que já dá para comprar. */
  readyPlan: { id: string; title: string } | null
  /** Primeiro da fila em que dá para separar dinheiro hoje sem mexer na reserva. */
  setAside: { id: string; title: string; cents: Cents } | null
}

export function nextStep(input: NextStepInput): NextStep {
  const { today, free } = input
  if (input.refusedEntries > 0) return { code: 'refused_entries', count: input.refusedEntries }

  const [overdue] = [...input.overdue].sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1))
  if (overdue !== undefined) return { code: 'overdue_card', ...overdue }

  if (free?.shortOn != null) {
    return { code: 'short', on: free.shortOn, missingCents: -free.lowest.cents }
  }
  const limit = addDays(today, DUE_SOON_DAYS)
  const [soon] = (free?.trail ?? [])
    .filter((d) => d.on <= limit)
    .flatMap((d) => d.items)
    // O que já está lançado sai sozinho; aqui só o que a pessoa ainda precisa pagar.
    .filter((i) => i.amountCents < 0 && i.source !== 'scheduled')
  if (soon !== undefined) return { code: 'due_soon', item: soon }

  if (input.pendingReview > 0) return { code: 'review', count: input.pendingReview }
  if (input.monthToClose !== null) return { code: 'close_month', month: input.monthToClose }
  if (input.readyPlan !== null) {
    return { code: 'plan_ready', planId: input.readyPlan.id, title: input.readyPlan.title }
  }
  if (input.setAside !== null) {
    const { id, title, cents } = input.setAside
    return { code: 'set_aside', planId: id, title, cents }
  }
  return { code: 'all_good' }
}
