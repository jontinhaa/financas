/**
 * Acompanhar um plano (ADR 0042): guarda um retrato pequeno do resultado e
 * compara com o de hoje. A data anda porque a vida muda; o app diz quanto
 * andou e o que mais pesou, e só avisa quando a mudança importa.
 */
import { z } from 'zod'

import { daysBetween } from '../../insights/context.ts'
import { isYearMonth, monthOf, type YearMonth } from '../../ledger/month.ts'
import { sumCents, type Cents } from '../../money.ts'
import { isLocalDate, type LocalDate } from '../../time.ts'
import { planMonth, type PlanTextContext } from './texts.ts'
import type { PlanEvaluation, PlansEvaluation } from './types.ts'

const cents = z.number().int().refine(Number.isSafeInteger, 'valor inválido')

/** O que fica gravado no plano (purchase_plans.last_snapshot). */
export const planSnapshotSchema = z.strictObject({
  on: z.string().refine(isLocalDate, 'data inválida'),
  /** O mês da recomendação; null = sem data. */
  month: z.string().refine(isYearMonth, 'mês inválido').nullable(),
  ready: z.boolean(),
  priceCents: cents,
  incomeCents: cents,
  spendingCents: cents,
  cashCents: cents,
})
export type PlanSnapshot = z.infer<typeof planSnapshotSchema>

/** O retrato de hoje; null = o plano ainda não tem resposta. */
export function snapshotOf(
  plan: PlanEvaluation,
  summary: PlansEvaluation['summary'],
  today: LocalDate,
): PlanSnapshot | null {
  if (plan.cost === null || summary.incomeCents === null || summary.spendingCents === null) {
    return null
  }
  return {
    on: today,
    month: plan.scenarios.likely.month,
    ready: plan.verdict === 'buy_now' || plan.verdict === 'buy_careful',
    priceCents: plan.cost.priceCents,
    incomeCents: summary.incomeCents,
    spendingCents: summary.spendingCents,
    cashCents: summary.cashCents,
  }
}

export type ChangeCause =
  | { code: 'income'; diffCents: Cents }
  | { code: 'spending'; diffCents: Cents }
  | { code: 'price'; diffCents: Cents }
  /** Dinheiro que entrou ou saiu além do esperado no período. */
  | { code: 'cash'; diffCents: Cents }

export interface PlanChange {
  kind: 'same' | 'ready' | 'not_ready' | 'earlier' | 'later' | 'lost' | 'found'
  /** Quantos meses a data andou (sempre positivo). */
  months: number
  before: YearMonth | null
  after: YearMonth | null
  /** Do que mais pesou para o que menos pesou. */
  causes: ChangeCause[]
}

const monthIndex = (m: YearMonth) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
/** Mudança menor que isto (% do valor) é ruído de um mês para o outro. */
const NOISE_PERCENT = 5

function causesOf(before: PlanSnapshot, after: PlanSnapshot): ChangeCause[] {
  const passed = Math.max(monthIndex(monthOf(after.on)) - monthIndex(monthOf(before.on)), 0)
  const expected = sumCents([
    before.cashCents,
    passed * sumCents([before.incomeCents, -before.spendingCents]),
  ])
  const all: { cause: ChangeCause; weight: number; base: Cents }[] = [
    {
      cause: { code: 'income', diffCents: sumCents([after.incomeCents, -before.incomeCents]) },
      // Renda e gasto pesam todo mês; um ano deixa os dois na escala do preço.
      weight: 12,
      base: before.incomeCents,
    },
    {
      cause: {
        code: 'spending',
        diffCents: sumCents([after.spendingCents, -before.spendingCents]),
      },
      weight: 12,
      base: before.spendingCents,
    },
    {
      cause: { code: 'price', diffCents: sumCents([after.priceCents, -before.priceCents]) },
      weight: 1,
      base: before.priceCents,
    },
    {
      cause: { code: 'cash', diffCents: sumCents([after.cashCents, -expected]) },
      weight: 1,
      base: before.incomeCents,
    },
  ]
  return all
    .filter(
      ({ cause, base }) =>
        cause.diffCents !== 0 && Math.abs(cause.diffCents) * 100 >= base * NOISE_PERCENT,
    )
    .sort((a, b) => Math.abs(b.cause.diffCents) * b.weight - Math.abs(a.cause.diffCents) * a.weight)
    .map(({ cause }) => cause)
}

/** Só as causas que empurram para o lado em que a data andou. */
function pushes(cause: ChangeCause, sooner: boolean): boolean {
  const helps =
    cause.code === 'income' || cause.code === 'cash' ? cause.diffCents > 0 : cause.diffCents < 0
  return helps === sooner
}

export function planChange(before: PlanSnapshot, after: PlanSnapshot): PlanChange {
  const base = { before: before.month, after: after.month }
  const build = (kind: PlanChange['kind'], months = 0): PlanChange => {
    const sooner = kind === 'ready' || kind === 'earlier' || kind === 'found'
    return {
      kind,
      months,
      ...base,
      causes: kind === 'same' ? [] : causesOf(before, after).filter((c) => pushes(c, sooner)),
    }
  }
  if (after.ready) return build(before.ready ? 'same' : 'ready')
  if (before.ready) return build('not_ready')
  if (after.month === null) return build(before.month === null ? 'same' : 'lost')
  if (before.month === null) return build('found')
  const moved = monthIndex(after.month) - monthIndex(before.month)
  return moved === 0 ? build('same') : build(moved < 0 ? 'earlier' : 'later', Math.abs(moved))
}

/** Entre dois avisos do mesmo plano, no mínimo isto. */
export const PLAN_NOTICE_GAP_DAYS = 20

/**
 * Vale um aviso? Ficar pronto, deixar de estar e perder a data valem. Data que
 * andou vale a partir de 2 meses, ou de 1 quando a compra está a até 3 meses.
 */
export function shouldNotifyChange(
  change: PlanChange,
  lastNotifiedOn: LocalDate | null,
  today: LocalDate,
): boolean {
  if (change.kind === 'same') return false
  if (change.kind === 'ready') return true
  if (lastNotifiedOn !== null && daysBetween(lastNotifiedOn, today) < PLAN_NOTICE_GAP_DAYS) {
    return false
  }
  if (change.kind !== 'earlier' && change.kind !== 'later') return true
  const near = change.before !== null && monthIndex(change.before) - monthIndex(monthOf(today)) <= 3
  return change.months >= (near ? 1 : 2)
}

function causeText(cause: ChangeCause, money: PlanTextContext['money']): string {
  const size = money(Math.abs(cause.diffCents))
  const up = cause.diffCents > 0
  switch (cause.code) {
    case 'income':
      return `a renda ${up ? 'subiu' : 'caiu'} ${size} por mês`
    case 'spending':
      return `o gasto ${up ? 'subiu' : 'caiu'} ${size} por mês`
    case 'price':
      return `o preço ${up ? 'subiu' : 'caiu'} ${size}`
    case 'cash':
      return up ? `entraram ${size} além do esperado` : `saíram ${size} além do esperado`
  }
}

export function renderChange(title: string, change: PlanChange, ctx: PlanTextContext): string {
  const { today, money } = ctx
  const [cause] = change.causes
  const why = cause === undefined ? '' : ` O que mais pesou: ${causeText(cause, money)}.`
  const after = change.after === null ? '' : planMonth(change.after, today)
  const months = change.months === 1 ? '1 mês' : `${String(change.months)} meses`
  switch (change.kind) {
    case 'same':
      return after === '' ? `${title}: nada mudou.` : `${title}: a data segue em ${after}.`
    case 'ready':
      return `${title}: chegou a hora, já dá para comprar sem aperto.${why}`
    case 'not_ready':
      return `${title}: deixou de caber sem aperto${after === '' ? '' : `, e a data foi para ${after}`}.${why}`
    case 'earlier':
      return `${title}: adiantou ${months}, agora é ${after}.${why}`
    case 'later':
      return `${title}: atrasou ${months}, agora é ${after}.${why}`
    case 'lost':
      return `${title}: no ritmo de hoje, ficou sem data.${why}`
    case 'found':
      return `${title}: agora tem data, ${after}.${why}`
  }
}
