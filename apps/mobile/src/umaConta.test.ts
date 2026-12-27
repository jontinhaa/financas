/**
 * Uma conta só para cada pergunta (ADR 0053): telas diferentes que respondem a mesma
 * coisa têm de dar o mesmo número, em qualquer dia do mês. Compara os dois lados com os
 * lançamentos da demonstração, pelos mesmos carregadores que as telas usam.
 */
import { buildAlertViews } from '@financas/app-data/alerts/domain/alertViews.ts'
import { loadAlerts } from '@financas/app-data/alerts/session/loadAlerts.ts'
import { loadBillsMonth } from '@financas/app-data/bills/session/useBillsMonth.ts'
import { isCardAccount, statementInput } from '@financas/app-data/card/session/useCardEntries.ts'
import { loadClosing } from '@financas/app-data/closing/session/closingData.ts'
import { loadToday } from '@financas/app-data/daily/loadToday.ts'
import { loadDashboard } from '@financas/app-data/dashboard/session/loadDashboard.ts'
import { loadUpcoming } from '@financas/app-data/dashboard/session/useUpcoming.ts'
import { cachedInsights } from '@financas/app-data/insights/session/useInsights.ts'
import type { LedgerResult } from '@financas/app-data/ledger/domain/errors.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  addDays,
  balancesByAccount,
  bankBalances,
  cardStatements,
  categoryRanking,
  creditPosition,
  currentStatement,
  monthOf,
  monthOutlook,
  monthProjection,
  monthRange,
  shiftMonth,
  sumCents,
} from '@financas/core'

import { createDemoLedger } from './demo/demoLedger.ts'
import { splitSavings } from './features/accounts/splitSavings.ts'

/** Começo, meio e fim de mês, virada de ano e o dia da fatura. */
const DAYS = [
  '2026-11-30',
  '2026-12-01',
  '2026-12-05',
  '2026-12-14',
  '2026-12-25',
  '2026-12-31',
  '2027-01-01',
  '2027-01-19',
  '2027-02-28',
]

const value = <T>(result: LedgerResult<T>): T => {
  if (!result.ok) throw new Error(result.error)
  return result.value
}

async function read(today: string) {
  const ledger = createDemoLedger(today)
  const { accounts, categories } = ledger
  const month = monthOf(today)
  const query = { month, today, accounts, categories }
  const [dashboard, insights, now, bills, upcoming, alerts, amounts] = await Promise.all([
    loadDashboard(ledger, query).then(value),
    cachedInsights(ledger, query).then(value),
    loadToday(ledger, { accounts, today }).then(value),
    loadBillsMonth(ledger, query).then(value),
    loadUpcoming(ledger, { accounts, today, days: 35 }).then(value),
    loadAlerts(ledger, today).then(value),
    ledger.listAllAmounts(today).then(value),
  ])
  const balances = balancesByAccount(accounts, amounts)
  return {
    ledger,
    accounts,
    categories,
    month,
    dashboard,
    insights,
    now,
    bills,
    upcoming,
    alerts,
    balances,
  }
}

for (const today of DAYS) {
  describe(`uma conta só, em ${today}`, () => {
    it('gasto do mês e previsão: Início e Painéis', async () => {
      const { dashboard, insights } = await read(today)
      const home = monthOutlook(dashboard.pace)
      const panel = monthProjection(insights)
      expect(home.spentCents).toBe(panel.spentSoFarCents)
      expect(home.projectedCents).toBe(panel.projectedCents)
    })

    it('gasto por categoria: Orçamento, Painéis e o aviso do teto', async () => {
      const { dashboard, insights, alerts, accounts, categories, month } = await read(today)
      const { first, nextFirst } = monthRange(month)
      const ranking = new Map(
        categoryRanking(insights, { from: first, to: addDays(nextFirst, -1) }).items.map((i) => [
          i.categoryId,
          i.cents,
        ]),
      )
      expect(dashboard.budgets.length).toBeGreaterThan(0)
      for (const { item } of dashboard.budgets) {
        expect(ranking.get(item.categoryId) ?? 0).toBe(item.spentCents)
      }
      for (const view of buildAlertViews(alerts.alerts, { ...alerts, accounts, categories })) {
        if (view.monitorKey !== 'budget_threshold' || view.outdated) continue
        const budget = dashboard.budgets.find(({ name }) => view.body.includes(name))
        if (budget === undefined) throw new Error(view.body)
        expect(view.body).toContain(formatBRL(budget.item.spentCents))
        expect(view.body).toContain(formatBRL(budget.item.plannedCents))
      }
    })

    it('saldo: Início, Contas e Painéis', async () => {
      const { now, balances, accounts, insights, dashboard } = await read(today)
      const open = accounts.filter((a) => a.archivedAt === null)
      const { spendCents, savedCents } = splitSavings(open, balances)
      expect(now.cashCents).toBe(spendCents)
      expect(now.savedCents).toBe(savedCents)
      const total = sumCents([spendCents, savedCents])
      expect(bankBalances(insights).totalCents).toBe(total)
      expect(dashboard.forecast?.cashBalanceCents).toBe(total)
    })

    it('fatura e limite: Contas, O que vem aí, Contas a pagar e Painéis', async () => {
      const { ledger, accounts, insights, upcoming, bills } = await read(today)
      for (const card of accounts.filter(isCardAccount)) {
        const input = statementInput(card, ledger.transactions, today)
        const all = cardStatements(input)
        const position = creditPosition(insights).cards.find((c) => c.accountId === card.id)
        expect(position?.openStatementCents).toBe(
          all.find((s) => s.status === 'open')?.totalCents ?? 0,
        )
        expect(position?.usedLimitCents).toBe(sumCents(all.map((s) => s.remainingCents)))
        const current = currentStatement(input)
        for (const item of [...upcoming.items, ...bills.others]) {
          if (item.source !== 'statement' || item.on !== current.dueOn) continue
          expect(-item.amountCents).toBe(current.remainingCents)
        }
      }
    })

    it('o que falta sair: Contas a pagar e O que vem aí', async () => {
      const { bills, upcoming, month } = await read(today)
      const last = addDays(monthRange(month).nextFirst, -1)
      const soon = upcoming.items.filter((i) => i.amountCents < 0 && i.on <= last)
      const open = bills.dues.filter((d) => d.state === 'due' || d.state === 'late')
      expect(bills.openCents).toBe(
        sumCents([
          ...open.map((d) => d.amountCents),
          ...soon.filter((i) => i.source !== 'bill').map((i) => -i.amountCents),
        ]),
      )
      for (const item of soon.filter((i) => i.source === 'bill')) {
        expect(open.map((d) => d.amountCents)).toContain(-item.amountCents)
      }
    })

    it('teto sugerido no Fechamento nunca nasce estourado', async () => {
      const { ledger, categories, dashboard, month } = await read(today)
      const closing = value(
        await loadClosing(ledger, { closed: shiftMonth(month, -1), categories }),
      )
      expect(closing.target).toBe(month)
      for (const s of closing.budgetSuggestions) {
        const own = dashboard.budgets.find((b) => b.item.categoryId === s.categoryId)
        expect(s.suggestedCents).toBeGreaterThan((own?.item.spentCents ?? 0) - 1)
      }
    })
  })
}

// Falha Y4: a poupança sozinha é o dinheiro do dia em todas as telas.
it('quem só tem poupança vê o mesmo "para usar" no Início e em Contas', async () => {
  const today = '2026-12-25'
  const ledger = createDemoLedger(today)
  const accounts = ledger.accounts.filter((a) => a.kind === 'savings')
  expect(accounts.length).toBeGreaterThan(0)
  const now = value(await loadToday(ledger, { accounts, today }))
  const balances = balancesByAccount(accounts, value(await ledger.listAllAmounts(today)))
  const split = splitSavings(accounts, balances)
  expect(split).toEqual({ spendCents: now.cashCents, savedCents: now.savedCents })
  expect(split.spendCents).toBeGreaterThan(0)
  expect(split.savedCents).toBe(0)
})
