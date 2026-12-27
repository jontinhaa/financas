/**
 * O retrato financeiro de onde saem os planos (ADR 0042): renda, gasto,
 * dívida do cartão, parcelas pela frente e dinheiro nas contas, tirados do
 * mesmo InsightsInput dos painéis.
 *
 * Cuidados que os outros cálculos do app ainda não têm (inventário de QA):
 * - o saldo soma só até hoje: lançamento com data futura não é dinheiro (A);
 * - a dívida de antes do app no cartão conta como dívida (P);
 * - o primeiro mês, se começou pela metade, não entra nas médias (O).
 */
import { cardStatements, cardLimit } from '../../card/statement.ts'
import { missingInstallmentsOf } from '../../card/missing.ts'
import { statementOf } from '../../card/cycle.ts'
import { averageCents } from '../../dashboard/flows.ts'
import { closedMonths, contextOf, daysBetween, inMonth, total } from '../../insights/context.ts'
import { bankAccounts, cardsOf, fixedTest, installmentEntries } from '../../insights/derive.ts'
import type { InsightsInput } from '../../insights/input.ts'
import { monthProjection } from '../../insights/panels.ts'
import { monthOf, type YearMonth } from '../../ledger/month.ts'
import { sumCents, type Cents } from '../../money.ts'
import type { PlanSettings } from './types.ts'

/** Quantos meses fechados entram nas contas. */
export const PLAN_HISTORY_MONTHS = 6
/** Com menos meses que isto, a faixa de renda e gasto ganha uma margem fixa. */
const BAND_MIN_MONTHS = 3
const SHORT_HISTORY_MARGIN_PERCENT = 15
/** Renda dita pela pessoa: o cenário conservador tira isto. */
const STATED_INCOME_MARGIN_PERCENT = 10
/** Variação da renda ((alto − baixo) ÷ típico) a partir da qual ela é irregular. */
const IRREGULAR_INCOME_PERCENT = 40
/** Os 2 últimos meses fora da faixa por mais disto = a renda mudou de patamar. */
const INCOME_SHIFT_PERCENT = 20
export const DEFAULT_RESERVE_MONTHS = 3
export const IRREGULAR_RESERVE_MONTHS = 6

/** Baixo, típico e alto de um valor mensal. */
export interface Band {
  lowCents: Cents
  typicalCents: Cents
  highCents: Cents
}

export interface Picture {
  /** Os meses fechados usados, do mais antigo ao mais novo. */
  months: YearMonth[]
  /** null = sem receita no histórico e a pessoa não disse. */
  income: Band | null
  incomeIsStated: boolean
  irregularIncome: boolean
  incomeShift: { fromCents: Cents; toCents: Cents } | null
  /** Gasto por mês sem as parcelas; null = sem mês fechado e a pessoa não disse. */
  spending: Band | null
  spendingIsStated: boolean
  /** Quanto costuma cair de parcela por mês. */
  installmentsTypicalCents: Cents
  /** Contas que não são cartão, até hoje. */
  bankCents: Cents
  /** O que se deve hoje nos cartões (sem as parcelas que ainda vão cair). */
  cardDebtCents: Cents
  /** Fatura vencida e não paga. */
  overdueCents: Cents
  /** Quanto o limite estourou, somando os cartões. */
  overLimitCents: Cents
  /** O maior limite livre entre os cartões; null = nenhum limite informado. */
  bestLimitCents: Cents | null
  /** Tem cartão cadastrado. */
  hasCard: boolean
  /** Parcelas que ainda vão cair, pelo mês da fatura. */
  committed: ReadonlyMap<YearMonth, Cents>
  /** Gastos já lançados com data futura, fora das parcelas. */
  scheduled: ReadonlyMap<YearMonth, Cents>
  /** O que já entrou e saiu neste mês (sem parcela). */
  incomeSoFarCents: Cents
  spentSoFarCents: Cents
  /**
   * O que ainda sai neste mês fora das parcelas: a previsão do Início e dos painéis
   * (ADR 0055). null = sem previsão, ou a pessoa disse quanto gasta.
   */
  monthRestCents: Cents | null
  reserveMonths: number
  /** Gasto típico das categorias que dá para cortar (sem fixo nem parcela). */
  flexible: { categoryId: string; cents: Cents }[]
  /** Dias desde o último lançamento; null = nenhum. */
  daysSinceLastEntry: number | null
}

const percentOf = (cents: Cents, percent: number): Cents => Math.round((cents * percent) / 100)

function medianOf(sorted: readonly Cents[]): Cents {
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] ?? 0
  return sorted.length % 2 === 1 ? upper : averageCents([sorted[middle - 1] ?? 0, upper])
}

/** Mediana, com o quarto de baixo e o de cima. Um mês fora da curva não puxa a conta. */
export function bandOf(values: readonly Cents[]): Band {
  if (values.length === 0) return { lowCents: 0, typicalCents: 0, highCents: 0 }
  const sorted = [...values].sort((a, b) => a - b)
  const typicalCents = medianOf(sorted)
  const low = sorted[Math.floor((sorted.length - 1) * 0.25)] ?? 0
  const high = sorted[Math.ceil((sorted.length - 1) * 0.75)] ?? 0
  if (values.length >= BAND_MIN_MONTHS) return { lowCents: low, typicalCents, highCents: high }
  // 1 ou 2 meses não mostram variação: uma margem fixa evita falsa certeza.
  return {
    lowCents: Math.min(low, percentOf(typicalCents, 100 - SHORT_HISTORY_MARGIN_PERCENT)),
    typicalCents,
    highCents: Math.max(high, percentOf(typicalCents, 100 + SHORT_HISTORY_MARGIN_PERCENT)),
  }
}

/** Emprego novo ou perdido: os 2 últimos meses do mesmo lado, longe de todos os outros. */
function incomeShiftOf(values: readonly Cents[]): Picture['incomeShift'] {
  if (values.length < 4) return null
  const before = values.slice(0, -2)
  const last = values.slice(-2)
  const from = medianOf([...before].sort((a, b) => a - b))
  const to = averageCents(last)
  const margin = percentOf(from, INCOME_SHIFT_PERCENT)
  const up = Math.min(...last) > Math.max(...before) && Math.min(...last) >= from + margin
  const down = Math.max(...last) < Math.min(...before) && Math.max(...last) <= from - margin
  return up || down ? { fromCents: from, toCents: to } : null
}

/** closedMonths já tira o primeiro mês pela metade. */
function usableMonths(input: InsightsInput): YearMonth[] {
  const { expensesByMonth, incomesByMonth } = contextOf(input)
  const active = closedMonths(input).filter(
    (m) => inMonth(expensesByMonth, m).length > 0 || inMonth(incomesByMonth, m).length > 0,
  )
  return active.slice(-PLAN_HISTORY_MONTHS)
}

function incomeOf(
  values: readonly Cents[],
  stated: Cents | null,
): Pick<Picture, 'income' | 'incomeIsStated' | 'irregularIncome' | 'incomeShift'> {
  if (stated !== null && stated > 0) {
    return {
      income: {
        lowCents: percentOf(stated, 100 - STATED_INCOME_MARGIN_PERCENT),
        typicalCents: stated,
        highCents: stated,
      },
      incomeIsStated: true,
      irregularIncome: false,
      incomeShift: null,
    }
  }
  const band = bandOf(values)
  if (values.length === 0 || values.every((v) => v <= 0)) {
    return { income: null, incomeIsStated: false, irregularIncome: false, incomeShift: null }
  }
  const shift = incomeShiftOf(values)
  if (shift !== null) {
    const typicalCents = shift.toCents
    return {
      // Subiu: o conservador ainda olha o patamar antigo. Caiu: o novo já é o baixo.
      income: {
        lowCents: Math.min(typicalCents, band.lowCents),
        typicalCents,
        highCents: Math.max(typicalCents, band.highCents),
      },
      incomeIsStated: false,
      irregularIncome: false,
      incomeShift: shift,
    }
  }
  const spread = band.highCents - band.lowCents
  return {
    income: band,
    incomeIsStated: false,
    irregularIncome:
      values.length >= BAND_MIN_MONTHS &&
      (values.some((v) => v <= 0) || spread * 100 >= band.typicalCents * IRREGULAR_INCOME_PERCENT),
    incomeShift: null,
  }
}

function addTo(map: Map<YearMonth, Cents>, month: YearMonth, cents: Cents): void {
  map.set(month, sumCents([map.get(month) ?? 0, cents]))
}

/** O resto do mês sem as parcelas, que entram à parte, pela fatura. */
function looseRestOf(input: InsightsInput): Cents | null {
  const { rest, averageMonths } = monthProjection(input)
  if (averageMonths.length === 0) return null
  const month = monthOf(input.today)
  const scheduled = total(
    inMonth(contextOf(input).expensesByMonth, month).filter(
      (f) => f.occurredOn > input.today && f.row.installmentGroupId === null,
    ),
  )
  const open = (input.commitments?.open ?? []).filter((o) => o.installment !== true)
  return sumCents([Math.max(scheduled, 0), ...open.map((o) => o.cents), rest.rhythmCents])
}

export function pictureOf(
  input: InsightsInput,
  settings: PlanSettings,
  extraIds: ReadonlySet<string> = new Set(),
): Picture {
  const { today } = input
  const { expenses, expensesByMonth, incomesByMonth } = contextOf(input)
  const months = usableMonths(input)
  const current = monthOf(today)

  const isInstallment = (f: { row: { installmentGroupId: string | null } }) =>
    f.row.installmentGroupId !== null
  const spentIn = (m: YearMonth) => inMonth(expensesByMonth, m)
  const loose = months.map((m) => total(spentIn(m).filter((f) => !isInstallment(f))))
  const parcels = months.map((m) => total(spentIn(m).filter(isInstallment)))
  const stated = settings.spendingCents
  const spending: Band | null =
    stated !== null && stated > 0
      ? {
          lowCents: stated,
          typicalCents: stated,
          highCents: percentOf(stated, 100 + STATED_INCOME_MARGIN_PERCENT),
        }
      : months.length === 0
        ? null
        : bandOf(loose)

  const incomePart = incomeOf(
    months.map((m) => total(inMonth(incomesByMonth, m))),
    settings.incomeCents,
  )

  // Contas até hoje (falha A do inventário: o futuro não é saldo).
  const banks = bankAccounts(input)
  const bankIds = new Set(banks.map((a) => a.id))
  const settled = input.rows.filter((r) => r.occurredOn <= today)
  const bankCents = sumCents([
    ...banks.map((a) => a.openingBalanceCents),
    ...settled.filter((r) => bankIds.has(r.accountId)).map((r) => r.amountCents),
  ])

  const committed = new Map<YearMonth, Cents>()
  const scheduled = new Map<YearMonth, Cents>()
  const debts: Cents[] = []
  const overdue: Cents[] = []
  const overLimit: Cents[] = []
  let bestLimitCents: Cents | null = null
  const cards = cardsOf(input)
  const cardById = new Map(cards.map((c) => [c.account.id, c]))
  for (const account of input.accounts) {
    if (account.kind !== 'credit_card' || account.archived) continue
    const balance = sumCents([
      account.openingBalanceCents,
      ...settled.filter((r) => r.accountId === account.id).map((r) => r.amountCents),
    ])
    if (balance < 0) debts.push(-balance)
  }
  for (const card of cards) {
    const missing = missingInstallmentsOf(installmentEntries(card), card.cycle).filter(
      (m) => m.on > today,
    )
    for (const m of missing) addTo(committed, m.month, m.cents)
    overdue.push(
      ...cardStatements(card.statementInput)
        .filter((s) => s.status === 'overdue')
        .map((s) => s.remainingCents),
    )
    const limit = card.account.card?.limitCents ?? null
    if (limit !== null) {
      const balance = sumCents([
        card.account.openingBalanceCents,
        ...card.rows.map((r) => r.amountCents),
        ...missing.map((m) => -m.cents),
      ])
      const { availableCents } = cardLimit(limit, balance)
      if (availableCents < 0) overLimit.push(-availableCents)
      bestLimitCents = Math.max(bestLimitCents ?? 0, availableCents)
    }
  }
  for (const flow of expenses) {
    if (flow.occurredOn <= today || flow.cents <= 0) continue
    const card = cardById.get(flow.accountId)
    const month =
      card === undefined ? monthOf(flow.occurredOn) : statementOf(flow.occurredOn, card.cycle).month
    addTo(isInstallment(flow) ? committed : scheduled, month, flow.cents)
  }

  const soFar = (flows: readonly { occurredOn: string; cents: Cents }[]) =>
    total(flows.filter((f) => f.occurredOn <= today))

  const isFixed = fixedTest(input)
  const byCategory = new Map<string, Map<YearMonth, Cents>>()
  for (const month of months) {
    for (const flow of spentIn(month)) {
      if (flow.rootId === null || isInstallment(flow) || isFixed(flow) !== null) continue
      const perMonth = byCategory.get(flow.rootId) ?? new Map<YearMonth, Cents>()
      byCategory.set(flow.rootId, perMonth)
      addTo(perMonth, month, flow.cents)
    }
  }
  const flexible = [...byCategory]
    .map(([categoryId, perMonth]) => ({
      categoryId,
      cents: bandOf(months.map((m) => perMonth.get(m) ?? 0)).typicalCents,
    }))
    .filter((c) => c.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.categoryId.localeCompare(b.categoryId))

  const lastEntry = settled.reduce<string | null>(
    (max, r) => (max === null || r.occurredOn > max ? r.occurredOn : max),
    null,
  )
  return {
    months,
    ...incomePart,
    spending,
    spendingIsStated: stated !== null && stated > 0,
    installmentsTypicalCents: bandOf(parcels).typicalCents,
    bankCents,
    cardDebtCents: sumCents(debts),
    overdueCents: sumCents(overdue),
    overLimitCents: sumCents(overLimit),
    bestLimitCents,
    hasCard: cards.length > 0,
    committed,
    scheduled,
    incomeSoFarCents: soFar(inMonth(incomesByMonth, current)),
    spentSoFarCents: soFar(
      spentIn(current).filter((f) => !isInstallment(f) && !extraIds.has(f.row.id)),
    ),
    monthRestCents:
      spending === null || (stated !== null && stated > 0) ? null : looseRestOf(input),
    reserveMonths:
      settings.reserveMonths ??
      (incomePart.irregularIncome ? IRREGULAR_RESERVE_MONTHS : DEFAULT_RESERVE_MONTHS),
    flexible,
    daysSinceLastEntry: lastEntry === null ? null : daysBetween(lastEntry, today),
  }
}
