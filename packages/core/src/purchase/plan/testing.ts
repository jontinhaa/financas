/** Vidas inventadas para os testes dos planos. Nada aqui é dado real. */
import { ACC, CAT, ACCOUNTS, makeInput, row } from '../../insights/test-input.ts'
import type { InsightAccount, InsightRow, InsightsInput } from '../../insights/input.ts'
import { shiftMonth } from '../../ledger/month.ts'
import type { Cents } from '../../money.ts'
import type { PlanInput, PlanSettings } from './types.ts'

export const TODAY = '2026-12-15'

export interface Life {
  /** Renda e gasto dos meses fechados, do mais antigo ao mais novo. */
  income: readonly Cents[]
  spending: readonly Cents[]
  /** Quanto há nas contas hoje. */
  cash: Cents
  /** Este mês já aconteceu inteiro (salário e gasto típicos lançados). */
  monthDone?: boolean
  extraRows?: readonly InsightRow[]
  accounts?: readonly InsightAccount[]
}

/** Um histórico com uma receita e dois gastos por mês, e o saldo pedido hoje. */
export function lifeOf(life: Life): InsightsInput {
  const count = life.income.length
  const rows: InsightRow[] = []
  life.income.forEach((income, i) => {
    const month = shiftMonth(TODAY.slice(0, 7), i - count)
    const spent = life.spending[i] ?? 0
    if (income > 0) rows.push(row(`${month}-01`, income, { categoryId: CAT.salary }))
    const fun = Math.floor(spent / 4)
    if (spent > 0) {
      rows.push(row(`${month}-03`, -(spent - fun), { categoryId: CAT.food }))
      rows.push(row(`${month}-10`, -fun, { categoryId: CAT.fun }))
    }
  })
  if (life.monthDone !== false && count > 0) {
    rows.push(row('2026-12-01', life.income.at(-1) ?? 0, { categoryId: CAT.salary }))
    rows.push(row('2026-12-03', -(life.spending.at(-1) ?? 0), { categoryId: CAT.food }))
  }
  rows.push(...(life.extraRows ?? []))
  const inBank = rows
    .filter((r) => r.accountId === ACC.bank && r.occurredOn <= TODAY)
    .reduce((sum, r) => sum + r.amountCents, 0)
  const accounts = (life.accounts ?? ACCOUNTS)
    .filter((a) => a.id === ACC.bank || a.id === ACC.card)
    .map((a) => (a.id === ACC.bank ? { ...a, openingBalanceCents: life.cash - inBank } : a))
  return makeInput(TODAY, rows, { accounts })
}

export const months = (count: number, cents: Cents): Cents[] =>
  Array.from({ length: count }, () => cents)

export const SETTINGS: PlanSettings = {
  reserveMonths: null,
  incomeCents: null,
  spendingCents: null,
  state: 'PA',
}

export function plan(extra: Partial<PlanInput> & { cents?: Cents } = {}): PlanInput {
  const { cents, ...rest } = extra
  return {
    id: 'plano',
    title: 'Celular',
    kind: 'electronics',
    priority: 1,
    price: cents === undefined ? null : { cents, source: 'typed', asOf: TODAY },
    targetMonth: null,
    targetIsFirm: false,
    tradeInCents: 0,
    savedElsewhereCents: 0,
    depositedCents: 0,
    chosenMonthlyCents: null,
    details: {},
    offers: [],
    ...rest,
  }
}
