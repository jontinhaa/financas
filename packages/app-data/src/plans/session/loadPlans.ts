/**
 * Junta desejos, detalhes, depósitos e o histórico, e pede a resposta ao core
 * (ADR 0042). Aqui não há conta: `evaluatePlans` decide, a tela mostra.
 */
import {
  DEFAULT_PLAN_SETTINGS,
  evaluatePlans,
  isWishOpen,
  planChange,
  planFromStored,
  planKindOf,
  planSnapshotSchema,
  snapshotOf,
  toLocalDate,
  type LocalDate,
  type PlanChange,
  type PlanEvaluation,
  type PlanInput,
  type PlansEvaluation,
  type PlansInput,
  type PlanSnapshot,
} from '@financas/core'

import { cachedInsights, type InsightsQuery } from '../../insights/session/useInsights.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Wish } from '../../ledger/domain/types.ts'
import type { PlanBook, PlanDeposit, PlanFields } from '../domain/types.ts'

export interface PlanItem {
  wish: Wish
  /** O que entrou na conta: serve de base para editar e para o "e se". */
  input: PlanInput
  evaluation: PlanEvaluation
  /** Do mais novo para o mais antigo. */
  deposits: PlanDeposit[]
  /** Quanto a data andou desde a última vez que a pessoa viu. */
  change: PlanChange | null
  /** O retrato de hoje, para guardar quando ela vir; null = sem resposta ainda. */
  snapshot: PlanSnapshot | null
}

export interface PlansData {
  today: LocalDate
  /** false = o banco ainda não guarda detalhes nem depósitos. */
  available: boolean
  items: PlanItem[]
  /** Comprados e desistidos, do mais novo para o mais antigo. */
  decided: Wish[]
  summary: PlansEvaluation['summary']
  settings: PlanBook['settings']
  /** A entrada inteira: o "e se" troca um pedaço e chama o core de novo. */
  input: PlansInput
}

/** Desejo da geladeira que ainda não virou plano: entra com as suposições do tipo. */
function defaultInput(wish: Wish, priority: number): PlanInput {
  return {
    id: wish.id,
    title: wish.title,
    kind: planKindOf(wish.title),
    priority,
    price: {
      cents: wish.amountCents,
      source: 'typed',
      asOf: toLocalDate(new Date(wish.createdAt)),
    },
    targetMonth: null,
    targetIsFirm: false,
    tradeInCents: 0,
    savedElsewhereCents: 0,
    depositedCents: 0,
    chosenMonthlyCents: null,
    details: {},
    offers: [],
  }
}

const MAX_PRIORITY = 99

export function planInputs(wishes: readonly Wish[], book: PlanBook): PlanInput[] {
  const rows = new Map(book.plans.map((p) => [p.wishId, p]))
  // O mais antigo primeiro: quem não tem fila entra depois de quem tem.
  const open = wishes
    .filter((w) => isWishOpen(w.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const last = Math.max(0, ...book.plans.map((p) => p.priority))
  let next = last
  return open
    .map((wish) => {
      const row = rows.get(wish.id)
      if (row === undefined) {
        next += 1
        return defaultInput(wish, Math.min(next, MAX_PRIORITY))
      }
      return planFromStored(
        { ...row, title: wish.title, amountCents: wish.amountCents },
        book.deposits,
        book.allocations,
      )
    })
    .sort((a, b) => a.priority - b.priority)
}

export async function loadPlans(
  gateway: LedgerGateway,
  { accounts, categories, today, settings = null }: InsightsQuery,
): Promise<LedgerResult<PlansData>> {
  const [wishes, book, insights] = await Promise.all([
    gateway.listWishes(),
    gateway.getPlanBook(),
    cachedInsights(gateway, { accounts, categories, today, settings }),
  ])
  if (!wishes.ok) return wishes
  if (!book.ok) return book
  if (!insights.ok) return insights

  const input: PlansInput = {
    insights: insights.value,
    plans: planInputs(wishes.value, book.value),
    settings: { ...DEFAULT_PLAN_SETTINGS, ...book.value.settings },
  }
  const result = evaluatePlans(input)
  const byId = new Map(wishes.value.map((w) => [w.id, w]))
  const items = result.plans.flatMap((evaluation): PlanItem[] => {
    const wish = byId.get(evaluation.planId)
    const own = input.plans.find((p) => p.id === evaluation.planId)
    if (wish === undefined || own === undefined) return []
    const seen = planSnapshotSchema.safeParse(
      book.value.plans.find((p) => p.wishId === wish.id)?.lastSnapshot,
    )
    const snapshot = snapshotOf(evaluation, result.summary, today)
    return [
      {
        wish,
        input: own,
        evaluation,
        deposits: book.value.deposits
          .filter((d) => d.wishId === wish.id)
          .sort((a, b) => b.happenedOn.localeCompare(a.happenedOn)),
        change: seen.success && snapshot !== null ? planChange(seen.data, snapshot) : null,
        snapshot,
      },
    ]
  })
  return ok({
    today,
    available: book.value.available,
    items,
    decided: wishes.value.filter((w) => !isWishOpen(w.status)),
    summary: result.summary,
    settings: book.value.settings,
    input,
  })
}

/** Os campos que a tela muda, a partir do plano que entrou na conta. */
export function fieldsOf(input: PlanInput): PlanFields {
  return {
    kind: input.kind,
    priority: input.priority,
    priceSource: input.price?.source ?? 'typed',
    priceAsOf: input.price?.asOf ?? toLocalDate(new Date()),
    targetMonth: input.targetMonth === null ? null : `${input.targetMonth}-01`,
    targetIsFirm: input.targetIsFirm,
    tradeInCents: input.tradeInCents,
    savedElsewhereCents: input.savedElsewhereCents,
    chosenMonthlyCents: input.chosenMonthlyCents,
    details: input.details,
    offers: input.offers,
  }
}
