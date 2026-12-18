/**
 * Invariantes de todos os painéis juntos e o teste de desempenho (plano dos
 * painéis, brief da rodada 3). Dados inventados.
 */
import { describe, expect, it } from 'vitest'

import { addDays, type LocalDate } from '../time.ts'
import type { InsightRow, InsightsInput } from './input.ts'
import * as panels from './panels.ts'
import { type Period } from './period.ts'
import { ACC, CAT, makeInput, row, transfer } from './test-input.ts'
import { wrapped } from './wrapped.ts'

/** Chama todas as funções dos painéis e a retrospectiva. */
function everything(input: InsightsInput, period: Period) {
  const month = input.today.slice(0, 7)
  return {
    share: panels.categoryShare(input, period),
    ranking: panels.categoryRanking(input, period),
    through: panels.moneyThrough(input, period),
    projection: panels.monthProjection(input),
    fixed: panels.fixedVsVariable(input, period),
    small: panels.smallExpenses(input, period),
    vsPrevious: panels.monthVsPrevious(input, month),
    lastYear: panels.sameMonthLastYear(input, month),
    banks: panels.bankBalances(input),
    credit: panels.creditPosition(input),
    averages: panels.monthlyAverages(input, 6),
    installments: panels.installmentCommitments(input),
    salary: panels.salaryDuration(input),
    saved: panels.ifSaved(input, { kind: 'category', categoryId: CAT.fun }, period),
    weekday: panels.weekdaySpend(input, period),
    weekend: panels.weekendVsWeekday(input, period),
    places: panels.topPlaces(input, period),
    fees: panels.feesAndInterest(input, period),
    heat: panels.heatCalendar(input, period),
    subscriptions: panels.subscriptionChanges(input),
    streak: panels.noVariableStreak(input),
    purchase: panels.biggestPurchase(input, period),
    payment: panels.biggestPayment(input, period),
    months: panels.heaviestMonths(input, period),
    records: panels.records(input),
    firstLast: panels.firstAndLast(input, { kind: 'category', categoryId: CAT.food }),
    achievements: panels.achievements(input),
    wrapped: wrapped(input, period),
  }
}

/** Histórico inventado e determinístico: compras, salário, faturas e transferências. */
function synthetic(count: number, today: LocalDate): InsightRow[] {
  const rows: InsightRow[] = []
  const places = ['MERCADO', 'PADARIA', 'UBER', 'POSTO', 'FARMACIA', 'RESTAURANTE', 'NETFLIX']
  const categories = [CAT.food, CAT.market, CAT.transport, CAT.fun, CAT.subs, CAT.fees, CAT.health]
  let seed = 7
  const next = () => (seed = (seed * 48_271) % 2_147_483_647)
  for (let i = 0; rows.length < count; i++) {
    const on = addDays(today, -(i % 1_000))
    const kind = next() % 20
    if (kind === 0) {
      rows.push(...transfer(on, 1_000 + (next() % 50_000), ACC.bank, ACC.card, `tr-${String(i)}`))
    } else if (kind === 1) {
      rows.push(row(on, 200_000 + (next() % 1_000), { categoryId: CAT.salary }))
    } else {
      rows.push(
        row(on, -(1 + (next() % 30_000)), {
          accountId: next() % 2 === 0 ? ACC.card : ACC.bank,
          categoryId: categories[next() % categories.length] ?? null,
          description: `${places[next() % places.length] ?? 'LOJA'} ${String(next() % 9)}`,
        }),
      )
    }
  }
  return rows
}

describe('invariantes', () => {
  const today = '2026-12-17'
  const rows = synthetic(3_000, today)
  const input = makeInput(today, rows)
  const period = { from: '2025-01-01', to: today }
  const out = everything(input, period)

  it('as fatias da pizza somam o total', () => {
    const sum = out.share.slices.reduce((acc, s) => acc + s.cents, out.share.other?.cents ?? 0)
    expect(sum).toBe(out.share.totalCents)
  })

  it('o ranking soma o total do período e bate com a pizza e com o que saiu', () => {
    expect(out.ranking.items.reduce((acc, i) => acc + i.cents, 0)).toBe(out.ranking.totalCents)
    expect(out.ranking.totalCents).toBe(out.share.totalCents)
    expect(out.through.outCents).toBe(out.share.totalCents)
    expect(out.fixed.fixedCents + out.fixed.variableCents).toBe(out.share.totalCents)
  })

  it('nenhuma linha de transferência aparece em nenhuma saída', () => {
    const transferIds = rows.filter((r) => r.transferId !== null).map((r) => r.id)
    expect(transferIds.length).toBeGreaterThan(0)
    const text = JSON.stringify(out)
    for (const id of transferIds) expect(text).not.toContain(`"${id}"`)
  })

  it('as 8 conquistas têm ids únicos', () => {
    expect(new Set(panels.ACHIEVEMENTS.map((a) => a.id)).size).toBe(8)
  })
})

/** O core não tem tipos de Node nem DOM: o console vem do globalThis. */
const log = (text: string) =>
  (globalThis as { console?: { info: (text: string) => void } }).console?.info(text)

describe('desempenho', () => {
  it('20.000 linhas: todas as funções juntas em menos de 300 ms', () => {
    const today = '2026-12-17'
    const period = { from: '2024-01-01', to: today }
    const rows = synthetic(20_000, today)
    // Três rodadas, cada uma com uma entrada nova (sem nada guardado do
    // cálculo anterior); vale a mediana, para uma pausa do coletor de lixo
    // não reprovar o CI sozinha.
    const times = [0, 1, 2].map(() => {
      const input = makeInput(today, rows)
      const start = Date.now()
      everything(input, period)
      return Date.now() - start
    })
    const median = [...times].sort((a, b) => a - b)[1] ?? Infinity
    log(`painéis com 20.000 linhas: ${times.join(', ')} ms (mediana ${String(median)} ms)`)
    expect(median).toBeLessThan(300)
  })
})
