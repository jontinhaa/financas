import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../../testing/fakeLedgerGateway.ts'
import { loadClosing } from './closingData.ts'

/** Nov. com R$ 240 em Alimentação e teto de R$ 150; dez. já passou da média. */
function book() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Banco Sol' })
  const food = ledger.category('Alimentação')
  for (const [occurredOn, amountCents] of [
    ['2026-11-05', -24000],
    ['2026-12-04', -50000],
  ] as const) {
    ledger.addTransaction({
      accountId: bank.id,
      categoryId: food.id,
      amountCents,
      occurredOn,
      description: 'Mercado Exemplo',
    })
  }
  ledger.budgets.push({ categoryId: food.id, month: '2026-08', plannedCents: 15000 })
  return ledger
}

async function closing(today: string) {
  const ledger = book()
  const categories = await ledger.listCategories()
  if (!categories.ok) throw new Error('sem categorias')
  const result = await loadClosing(ledger, {
    closed: '2026-11',
    categories: categories.value,
    today,
  })
  if (!result.ok) throw new Error(result.error)
  return result.value
}

describe('teto sugerido no fechamento', () => {
  it('até o dia 15 vale para o mês que corre, e o que ele já gastou segura', async () => {
    const view = await closing('2026-12-15')
    expect(view.budgetTarget).toBe('2026-12')
    expect(view.budgetSuggestions).toEqual([])
  })

  it('do dia 16 em diante vale para o seguinte, que ainda não gastou nada', async () => {
    const view = await closing('2026-12-16')
    expect(view.budgetTarget).toBe('2027-01')
    expect(view.target).toBe('2026-12')
    expect(view.budgetSuggestions).toMatchObject([
      { currentCents: 15000, suggestedCents: 24000, averageCents: 24000 },
    ])
  })
})
