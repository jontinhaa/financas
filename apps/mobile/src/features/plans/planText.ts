/** Frases curtas dos planos. Os números e os motivos vêm do core; aqui só a voz do app. */
import { categoryLabel } from '@financas/app-data/assistant/domain/categoryLabel.ts'
import type { PlansData } from '@financas/app-data/plans/session/loadPlans.ts'
import { useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  monthOf,
  planMonth,
  renderReason,
  toLocalDate,
  type LocalDate,
  type PlanEvaluation,
  type PlanTextContext,
  type Reason,
} from '@financas/core'
import { useMemo } from 'react'

export function usePlanText(plans: PlansData | null): PlanTextContext {
  const { categories } = useLedgerData()
  return useMemo(
    () => ({
      today: plans?.today ?? toLocalDate(new Date()),
      money: formatBRL,
      categoryName: categoryLabel(categories),
      planTitle: (id) => plans?.items.find((i) => i.wish.id === id)?.wish.title ?? 'Outro plano',
    }),
    [categories, plans],
  )
}

/** "março de 2027" não se parte: o ano sozinho na linha de baixo parecia sobra. */
const together = (text: string) => text.replace(/ de (?=\d{4}\b)/u, '\u00a0de\u00a0')

export type VerdictTone = 'good' | 'calm' | 'no'

/** Motivo que joga a favor. O resto explica por que ainda não. */
const GOOD_REASONS = new Set<Reason['code']>(['small_purchase', 'reserve_kept', 'slack_kept'])
export const isGoodReason = (reason: Reason) => GOOD_REASONS.has(reason.code)

export function verdictText(
  plan: PlanEvaluation,
  ctx: PlanTextContext,
): { title: string; detail: string; tone: VerdictTone } {
  const { money, today } = ctx
  const [first] = plan.reasons
  const why = first === undefined ? '' : renderReason(first, ctx)
  switch (plan.verdict) {
    case 'buy_now':
      return { title: 'Pode comprar', detail: why, tone: 'good' }
    case 'buy_careful':
      return {
        title: 'Dá, com cuidado',
        detail: 'Cabe hoje, mas um mês ruim deixaria a reserva curta.',
        tone: 'good',
      }
    case 'wait':
      return {
        title:
          plan.month === null || plan.month === monthOf(today)
            ? 'Espere o fim do mês'
            : together(`Espere até ${planMonth(plan.month, today)}`),
        detail: why,
        tone: 'calm',
      }
    case 'cheaper':
      return {
        title:
          plan.cheaper === null ? 'Esse preço não cabe' : `Até ${money(plan.cheaper.cents)}, dá`,
        detail:
          plan.cheaper === null
            ? why
            : `Esse preço não cabe, mas um mais barato cabe em ${planMonth(plan.cheaper.month, today)}.`,
        tone: 'calm',
      }
    case 'not_recommended':
      return { title: 'Por enquanto, não', detail: why, tone: 'no' }
    case 'need_data':
      return {
        title: 'Falta um dado',
        detail: plan.questions.find((q) => q.required)?.text ?? why,
        tone: 'calm',
      }
  }
}

/** "3 meses" até a data, para o cartão da lista. */
export function shortWhen(plan: PlanEvaluation, today: LocalDate): string {
  const { month, monthsAway } = plan.scenarios.likely
  if (month === null) return 'Sem data ainda'
  return monthsAway === 0 ? 'Agora' : planMonth(month, today)
}
