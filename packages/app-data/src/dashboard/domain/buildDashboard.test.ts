import { describe, expect, it } from 'vitest'

import type { Account, Category, Transaction } from '../../ledger/domain/types.ts'
import {
  buildDashboard,
  dashboardRange,
  UNCATEGORIZED,
  type DashboardInput,
} from './buildDashboard.ts'

const category = (
  id: string,
  kind: Category['kind'],
  parentId: string | null = null,
): Category => ({
  id,
  name: `${(id[0] ?? '').toUpperCase()}${id.slice(1)}`,
  kind,
  parentId,
  archivedAt: null,
})

const account = (id: string, kind: Account['kind'] = 'checking'): Account => ({
  id,
  name: id,
  kind,
  openingBalanceCents: 0,
  archivedAt: null,
  card: kind === 'credit_card' ? { closingDay: 3, dueDay: 10, limitCents: null } : null,
})

let seq = 0
const tx = (
  occurredOn: string,
  amountCents: number,
  extra: Partial<Transaction> = {},
): Transaction => ({
  id: `t${String(++seq)}`,
  accountId: 'banco',
  categoryId: null,
  amountCents,
  occurredOn,
  description: 'x',
  source: 'manual',
  status: 'confirmed',
  createdAt: '2026-12-01T00:00:00Z',
  importId: null,
  bankDescription: null,
  tagIds: [],
  transferId: null,
  installment: null,
  ...extra,
})

const base: DashboardInput = {
  month: '2026-12',
  today: '2026-12-10',
  accounts: [account('banco'), account('cartao', 'credit_card')],
  categories: [
    category('mercado', 'expense'),
    category('casa', 'expense'),
    category('luz', 'expense', 'casa'),
    category('salario', 'income'),
  ],
  transactions: [],
  firstActivity: '2026-10-01',
  budgets: [],
  reimbursements: [],
  balances: new Map(),
  cardTransactions: [],
}

describe('dashboardRange', () => {
  it('lê do primeiro mês da média até o fim do mês mostrado', () => {
    expect(dashboardRange('2026-12', '2020-01-01')).toEqual({
      first: '2026-09-01',
      until: '2027-01-01',
    })
    expect(dashboardRange('2026-12', null)).toEqual({ first: '2026-12-01', until: '2027-01-01' })
  })
})

describe('buildDashboard', () => {
  it('soma gasto e receita do mês sem transferência e sem a parte reembolsável', () => {
    const almoco = tx('2026-12-05', -12000, { categoryId: 'mercado' })
    const dashboard = buildDashboard({
      ...base,
      transactions: [
        almoco,
        tx('2026-12-05', 500000, { categoryId: 'salario' }),
        tx('2026-12-06', -30000, { transferId: 'p' }),
        tx('2026-11-20', -99999, { categoryId: 'mercado' }),
      ],
      reimbursements: [
        {
          id: 'r',
          expenseTransactionId: almoco.id,
          debtorName: 'Ana',
          amountCents: 4000,
          settledOn: null,
          settledTransactionId: null,
          createdAt: '2026-12-05T00:00:00Z',
        },
      ],
    })
    expect(dashboard.spentCents).toBe(8000)
    expect(dashboard.incomeCents).toBe(500000)
    expect(dashboard.receivables.totalCents).toBe(4000)
    expect(dashboard.incomeSources).toEqual([{ name: 'Salario', cents: 500000 }])
  })

  it('teto vale com o gasto da subcategoria e mostra o nome da categoria', () => {
    const dashboard = buildDashboard({
      ...base,
      transactions: [tx('2026-12-02', -8500, { categoryId: 'luz' })],
      budgets: [{ categoryId: 'casa', month: '2026-11', plannedCents: 10000 }],
    })
    expect(dashboard.budgets).toHaveLength(1)
    expect(dashboard.budgets[0]?.name).toBe('Casa')
    expect(dashboard.budgets[0]?.item).toMatchObject({
      spentCents: 8500,
      percent: 85,
      level: 'warning',
    })
  })

  it('previsão só no mês corrente, com saldo, faturas e médias', () => {
    const input = {
      ...base,
      transactions: [tx('2026-10-28', -60000), tx('2026-11-28', -60000), tx('2026-12-02', -40000)],
      balances: new Map([
        ['banco', 200000],
        ['cartao', -5000],
      ]),
      cardTransactions: [tx('2026-11-20', -5000, { accountId: 'cartao' })],
    }
    const now = buildDashboard(input)
    expect(now.historyMonths).toBe(2)
    expect(now.forecast).toMatchObject({
      cashBalanceCents: 200000,
      cardDueCents: 5000,
      expectedSpendingCents: 60000,
      forecastCents: 200000 - 5000 - 60000,
    })
    expect(buildDashboard({ ...input, month: '2026-11' }).forecast).toBeNull()
  })

  it('lançamento com data futura entra na previsão, e o de outro mês fica de fora', () => {
    const forecast = buildDashboard({
      ...base,
      transactions: [tx('2026-12-28', -30000), tx('2027-01-05', -90000)],
      balances: new Map([['banco', 200000]]),
      cardTransactions: [],
    }).forecast
    expect(forecast).toMatchObject({
      cashBalanceCents: 200000,
      scheduledCents: -30000,
      forecastCents: 170000,
    })
  })

  it('o que mudou compara só os mesmos dias dos outros meses', () => {
    const input = {
      ...base,
      firstActivity: '2026-11-02',
      transactions: [tx('2026-11-02', -1000), tx('2026-11-29', -90000), tx('2026-12-02', -4000)],
    }
    expect(buildDashboard(input).changes.map((c) => c.item)).toEqual([
      expect.objectContaining({ currentCents: 4000, averageCents: 1000, diffCents: 3000 }),
    ])
    expect(buildDashboard({ ...input, month: '2026-11' }).changes).toEqual([])
  })

  it('gasto sem categoria aparece com o nome padrão no comparativo', () => {
    const dashboard = buildDashboard({ ...base, transactions: [tx('2026-12-02', -100)] })
    expect(dashboard.comparison.map((c) => c.name)).toEqual([UNCATEGORIZED])
  })
})

describe('cartão arquivado', () => {
  it('o gasto antigo dele não vira gasto que ainda deve sair da conta', () => {
    const archived = { ...account('velho', 'credit_card'), archivedAt: '2026-12-01T00:00:00Z' }
    const { forecast } = buildDashboard({
      ...base,
      accounts: [...base.accounts, archived],
      transactions: [
        tx('2026-10-10', -30000, { accountId: 'velho' }),
        tx('2026-11-10', -30000, { accountId: 'velho' }),
      ],
      balances: new Map([['banco', 100000]]),
    })
    expect(forecast).toMatchObject({ expectedSpendingCents: 0, forecastCents: 100000 })
  })
})
