/** Falha Z2: acertar o saldo com o banco muda só o saldo, nunca o que a pessoa gastou ou recebeu. */
import { balancesByAccount, monthOutlook, shiftMonth } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { loadDashboard } from '../dashboard/session/loadDashboard.ts'
import { cachedInsights } from '../insights/session/useInsights.ts'
import { noteLedgerChange } from '../ledger/session/ledgerWrites.ts'
import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'

async function look(today: string, diffCents: number) {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Banco Sol', openingBalanceCents: 1_000_000 })
  const food = ledger.category('Mercado').id
  const salary = ledger.category('Salário').id
  for (let back = 6; back >= 0; back--) {
    const month = shiftMonth('2027-01', -back)
    const add = (day: string, amountCents: number, description: string, categoryId: string) => {
      const occurredOn = `${month}-${day}`
      if (occurredOn > today) return
      ledger.addTransaction({
        accountId: bank.id,
        categoryId,
        amountCents,
        occurredOn,
        description,
      })
    }
    add('05', 300_000, 'Salário Exemplo', salary)
    for (const [i, day] of ['04', '11', '18', '27'].entries()) {
      add(day, -30_000 - i * 1000, `Mercado ${String(i)}`, food)
    }
  }
  const { name, kind, card, openingBalanceCents } = bank
  await ledger.updateAccount(bank.id, {
    name,
    kind,
    card,
    openingBalanceCents: openingBalanceCents + diffCents,
  })
  noteLedgerChange()
  const query = {
    month: today.slice(0, 7),
    today,
    accounts: ledger.accounts,
    categories: ledger.categories,
  }
  const dashboard = await loadDashboard(ledger, query)
  const insights = await cachedInsights(ledger, query)
  if (!dashboard.ok || !insights.ok) throw new Error('não leu')
  return {
    balance: balancesByAccount(ledger.accounts, ledger.transactions).get(bank.id) ?? 0,
    outlook: monthOutlook(dashboard.value.pace),
    pace: dashboard.value.pace,
    rows: insights.value.rows.map((r) => [r.occurredOn, r.amountCents, r.description]),
  }
}

describe('acerto de saldo', () => {
  it.each(['2026-12-20', '2027-01-20'])(
    'em %s, o saldo muda e gasto, previsão e média ficam iguais',
    async (today) => {
      const before = await look(today, 0)
      const after = await look(today, -120_000)
      expect(after.balance).toBe(before.balance - 120_000)
      expect(after.outlook).toEqual(before.outlook)
      expect(after.pace).toEqual(before.pace)
      expect(after.rows).toEqual(before.rows)
    },
  )
})
