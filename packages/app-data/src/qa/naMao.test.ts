/**
 * As contas que uma pessoa faz na calculadora ao passar de uma tela para outra (ADR
 * 0055), refeitas em dezenas de livros inventados e em dias diferentes do mês. Se uma
 * tela passar a contar diferente da outra, cai aqui antes de chegar a uma foto.
 */
import {
  addDays,
  billsRightAfter,
  categoryShare,
  freeChoices,
  monthOf,
  monthOutlook,
  monthProjection,
  monthRange,
  projectedPace,
  shiftMonth,
  sumCents,
  toFlows,
  totalsOf,
  type LocalDate,
} from '@financas/core'
import { describe, expect, it } from 'vitest'

import { loadSimulationBase, simulate } from '../beforeBuying/session/simulationBase.ts'
import { loadBillsMonth } from '../bills/session/useBillsMonth.ts'
import { loadToday } from '../daily/loadToday.ts'
import { loadDashboard } from '../dashboard/session/loadDashboard.ts'
import { cachedInsights } from '../insights/session/useInsights.ts'
import type { LedgerResult } from '../ledger/domain/errors.ts'
import { loadPlans } from '../plans/session/loadPlans.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

const value = <T>(result: LedgerResult<T>): T => {
  if (!result.ok) throw new Error(result.error)
  return result.value
}

function randomFrom(seed: number) {
  let state = seed * 7919 + 17
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
  return {
    chance: (p: number) => next() < p,
    between: (min: number, max: number) => Math.floor(min + next() * (max - min + 1)),
  }
}

const NAMES = [
  'Mercado Um',
  'Padaria Dois',
  'Posto Tres',
  'Loja Quatro',
  'Bar Cinco',
  'Cinema Seis',
]

function makeLedger(seed: number, today: LocalDate): FakeLedgerGateway {
  const { chance, between } = randomFrom(seed)
  const ledger = new FakeLedgerGateway()
  const cat = (name: string) => ledger.category(name).id
  const bank = ledger.addAccount({ name: 'Banco', openingBalanceCents: between(0, 900000) })
  if (chance(0.7)) {
    ledger.addAccount({
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: between(0, 2500000),
    })
  }
  const cards = Array.from({ length: between(0, 2) }, (_, i) => {
    const closingDay = between(1, 28)
    // Fechar e vencer no mesmo dia não existe.
    const dueDay = ((closingDay + between(5, 12) - 1) % 28) + 1
    return ledger.addAccount({
      name: `Cartão ${String(i)}`,
      kind: 'credit_card',
      card: { closingDay, dueDay, limitCents: 800000 },
    })
  })
  const spendFrom = () =>
    cards.length > 0 && chance(0.6) ? (cards[between(0, cards.length - 1)] ?? bank) : bank
  const current = monthOf(today)
  const salaryDay = between(1, 28)
  const salary = between(200000, 700000)
  const rentDay = between(1, 28)
  const rent = between(60000, 180000)
  const streamingDay = between(1, 28)
  const streaming = { on: spendFrom(), cents: between(2000, 6000) }
  const day = (month: string, d: number): LocalDate => `${month}-${String(d).padStart(2, '0')}`
  const add = (
    accountId: string,
    occurredOn: LocalDate,
    amountCents: number,
    description: string,
    categoryId: string | null,
  ) => ledger.addTransaction({ accountId, occurredOn, amountCents, description, categoryId })

  for (let back = between(1, 7); back >= 0; back--) {
    const month = shiftMonth(current, -back)
    const until = back === 0 ? today : addDays(monthRange(month).nextFirst, -1)
    const put = (d: number, run: (on: LocalDate) => void) => {
      if (day(month, d) <= until) run(day(month, d))
    }
    put(salaryDay, (on) => add(bank.id, on, salary, 'Salario Empresa', cat('Salário')))
    // Às vezes a conta do mês ainda não foi paga, mesmo vencida.
    if (back > 0 || chance(0.7)) {
      put(rentDay, (on) => add(bank.id, on, -rent, 'Aluguel Casa', cat('Alimentação')))
    }
    put(streamingDay, (on) =>
      add(streaming.on.id, on, -streaming.cents, 'Streaming Arara', cat('Transporte')),
    )
    for (let i = between(3, 14); i > 0; i--) {
      put(between(1, 28), (on) => {
        const own = chance(0.15) ? null : cat(['Mercado', 'Alimentação', 'Transporte'][i % 3] ?? '')
        const cents = -between(500, 45000)
        const spent = add(spendFrom().id, on, cents, NAMES[between(0, 5)] ?? '', own)
        if (chance(0.08)) {
          ledger.addReimbursement({
            expenseTransactionId: spent.id,
            debtorName: 'Bia',
            amountCents: Math.ceil(-cents / 2),
          })
        }
        if (chance(0.05)) add(bank.id, on, between(100, 3000), 'Estorno', cat('Mercado'))
      })
    }
  }
  // Compra parcelada, com parcelas já gravadas para a frente.
  const [card] = cards
  if (card !== undefined && chance(0.6)) {
    const count = between(2, 8)
    const groupId = crypto.randomUUID()
    const first = addDays(today, -between(0, 70))
    for (let n = 0; n < count; n++) {
      ledger.addTransaction({
        accountId: card.id,
        categoryId: cat('Mercado'),
        occurredOn: day(shiftMonth(monthOf(first), n), Math.min(Number(first.slice(8, 10)), 28)),
        amountCents: -between(4000, 30000),
        description: 'Geladeira nova',
        installment: { groupId, number: n + 1, count },
      })
    }
  }
  if (chance(0.5)) {
    ledger.billBook.bills.push({
      id: crypto.randomUUID(),
      name: chance(0.5) ? 'Aluguel Casa' : 'Energia',
      amountCents: rent,
      varies: chance(0.5),
      cadence: 'monthly',
      firstDueOn: day(shiftMonth(current, -between(0, 1)), rentDay),
      endsOn: null,
      categoryId: null,
      accountId: chance(0.5) ? bank.id : null,
      seriesKey: null,
    })
  }
  if (chance(0.3)) {
    add(bank.id, addDays(today, between(1, 12)), -between(1000, 40000), 'Marcado', cat('Mercado'))
  }
  ledger.addWish({ title: 'Notebook', amountCents: between(50000, 900000) })
  if (chance(0.5)) ledger.addWish({ title: 'Sofá', amountCents: between(50000, 400000) })
  return ledger
}

const BOOKS = Array.from({ length: 60 }, (_, seed) => {
  const { between } = randomFrom(seed + 1000)
  const today = addDays('2026-11-01', between(0, 150))
  return { seed, today }
})

describe.each(BOOKS)('na calculadora, livro $seed em $today', ({ seed, today }) => {
  const read = async () => {
    const ledger = makeLedger(seed, today)
    const { accounts, categories } = ledger
    const month = monthOf(today)
    const query = { month, today, accounts, categories }
    const [dashboard, insights, now, bills, base, plans] = await Promise.all([
      loadDashboard(ledger, query).then(value),
      cachedInsights(ledger, query).then(value),
      loadToday(ledger, { accounts, today }).then(value),
      loadBillsMonth(ledger, query).then(value),
      loadSimulationBase(ledger, query).then(value),
      loadPlans(ledger, query).then(value),
    ])
    return { ledger, categories, month, dashboard, insights, now, bills, base, plans }
  }

  it('previsão: igual no Início e nos Painéis, com parcelas que somam, e nunca abaixo do que falta sair', async () => {
    const { dashboard, insights, bills } = await read()
    const home = monthOutlook(dashboard.pace)
    const panel = monthProjection(insights)
    expect(panel.spentSoFarCents).toBe(home.spentCents)
    if (home.projectedCents !== null) expect(panel.projectedCents).toBe(home.projectedCents)
    const { scheduledCents, openCents, rhythmCents } = panel.rest
    expect(panel.spentSoFarCents + scheduledCents + openCents + rhythmCents).toBe(
      panel.projectedCents,
    )
    // Gasto + "Falta sair" de Contas a pagar, menos as faturas: essas compras já contaram.
    const statements = sumCents(
      bills.others.filter((i) => i.source === 'statement').map((i) => -i.amountCents),
    )
    expect(panel.projectedCents).toBeGreaterThanOrEqual(
      panel.spentSoFarCents + bills.openCents - statements,
    )
    const line = projectedPace(dashboard.pace)
    if (line.length > 0) expect(line.at(-1)?.cents).toBe(home.projectedCents)
  })

  it('Lançamentos: entrou, saiu e sobrou são os do Início', async () => {
    const { ledger, categories, month, dashboard } = await read()
    const rows = value(await ledger.listMonthTransactions(month))
    const kinds = new Map(categories.map((c) => [c.id, c.kind]))
    const totals = totalsOf(toFlows(rows, kinds, ledger.reimbursements))
    expect(totals.spentCents).toBe(dashboard.spentCents)
    expect(totals.incomeCents).toBe(dashboard.incomeCents)
  })

  it('as fatias da pizza somam 100 e o total', async () => {
    const { insights, month } = await read()
    const { first, nextFirst } = monthRange(month)
    const share = categoryShare(insights, { from: first, to: addDays(nextFirst, -1) })
    if (share.totalCents <= 0) return
    const all = [...share.slices, ...(share.other === null ? [] : [share.other])]
    expect(sumCents(all.map((s) => s.cents))).toBe(share.totalCents)
    // Um grupo de sobras negativo (só estornos) não tem fatia para fechar a conta.
    if (all.every((s) => s.cents >= 0)) {
      expect(all.reduce((sum, s) => sum + s.sharePercent, 0)).toBe(100)
    }
  })

  it('gastando o livre por dia todo dia, nada fica descoberto até a próxima entrada', async () => {
    const { now } = await read()
    const { free } = now
    if (free === null) return
    const bills = sumCents(billsRightAfter(free).map((b) => -b.amountCents))
    const choices = freeChoices(free)
    expect(choices.map((c) => c.kind)).toEqual(bills === 0 ? ['plain'] : ['keeping', 'leaving'])
    for (const { kind, perDayCents, freeCents } of choices) {
      const keep = kind === 'keeping' ? bills : 0
      expect(freeCents).toBe(free.freeCents - keep)
      if (perDayCents === 0) continue
      free.trail
        .filter((d) => d.on <= free.until)
        .forEach((d, i) => {
          expect(d.cents - perDayCents * (i + 1)).toBeGreaterThanOrEqual(0)
        })
      const eve = free.trail.find((d) => d.on === free.until)
      if (eve !== undefined) {
        expect(eve.cents - perDayCents * free.days).toBeGreaterThanOrEqual(keep)
      }
    }
  })

  it('a folga da compra à vista é a do mês: entra, menos a previsão, menos a compra', async () => {
    const { base, dashboard } = await read()
    const sim = simulate(base, { totalCents: 30000, installments: 1, cardId: null }, today)
    const { projectedCents } = monthOutlook(dashboard.pace)
    if (sim.minSlackCents === null || projectedCents === null) return
    const income = Math.max(dashboard.incomeCents, sim.averageIncomeCents)
    expect(sim.minSlackCents).toBe(income - projectedCents - 30000)
  })

  it('planos: cada conta fecha com as parcelas que a folha mostra', async () => {
    const { plans, insights, dashboard } = await read()
    const { summary } = plans
    const { rest, averageMonths } = monthProjection(insights)
    const open = (insights.commitments?.open ?? []).filter((o) => o.installment !== true)
    const out = rest.rhythmCents + sumCents(open.map((o) => o.cents))
    const still = Math.max((summary.incomeCents ?? 0) - dashboard.incomeCents, 0)
    for (const { evaluation } of plans.items) {
      const { account, contribution, reasons } = evaluation
      if (account === null) continue
      expect(account.bankCents - account.cardDebtCents).toBe(summary.cashCents)
      expect(
        account.bankCents -
          account.cardDebtCents -
          account.guardedCents +
          account.monthIncomeCents -
          account.monthRestCents -
          account.upfrontCents,
      ).toBe(account.leftCents)
      if (account.reserveCents > 0 && account.monthlyCostCents === 0) {
        expect(account.reserveCents).toBe(summary.reserveCents)
      }
      const gap = reasons.find((r) => r.code === 'reserve_gap')
      if (gap !== undefined) {
        expect(gap.haveCents).toBe(account.leftCents)
        expect(gap.needCents).toBe(account.reserveCents)
      }
      // "Se entrar tanto hoje" cobre o que falta para a reserva, no mínimo.
      const lump = evaluation.levers.find((l) => l.type === 'lump_sum')
      if (lump !== undefined) {
        expect(lump.cents).toBeGreaterThanOrEqual(account.reserveCents - account.leftCents)
      }
      // Separar hoje nunca passa do que existe acima da reserva.
      const now = contribution?.setAsideNowCents ?? 0
      if (now > 0 && account.reserveCents > 0) {
        expect(now).toBeLessThanOrEqual(account.leftCents + account.upfrontCents)
      }
      // O que ainda sai é o dos Painéis; só some da conta quando entra mais do que isso.
      if (averageMonths.length > 0 && out > still) {
        expect(account.monthRestCents).toBeGreaterThanOrEqual(out)
      }
    }
  })
})
