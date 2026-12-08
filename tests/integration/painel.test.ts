/**
 * Painel do mês pelo adaptador real do app, contra o Supabase local
 * (ADR 0016): teto do orçamento pela função set_budget, reembolso com as
 * conferências adiadas do banco chegando como erro traduzido, a baixa e o
 * isolamento entre duas pessoas.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import type { LedgerGateway } from '../../apps/web/src/features/ledger/data/ledgerGateway.ts'
import { createSupabaseLedgerGateway } from '../../apps/web/src/features/ledger/data/supabaseLedgerGateway.ts'
import { effectiveBudgets } from '../../packages/core/src/index.ts'
import { createReadyUser, type ReadyUser } from './support.ts'

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

describe('painel pelo adaptador real', () => {
  let ana: ReadyUser
  let bia: ReadyUser
  let gateway: LedgerGateway
  let lunchId: string
  let pixId: string
  let marketId: string

  beforeAll(async () => {
    ana = await createReadyUser('painel-a')
    bia = await createReadyUser('painel-b')
    gateway = createSupabaseLedgerGateway(ana.client)
    const accountId = value(
      await gateway.createAccount({
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    ).id
    const categories = value(await gateway.listCategories())
    marketId = categories.find((c) => c.name === 'Mercado')?.id ?? ''
    lunchId = value(
      await gateway.createTransaction({
        accountId,
        categoryId: marketId,
        amountCents: -12000,
        occurredOn: '2026-12-05',
        description: 'Almoço',
      }),
    ).id
    pixId = value(
      await gateway.createTransaction({
        accountId,
        categoryId: null,
        amountCents: 4000,
        occurredOn: '2026-12-07',
        description: 'Pix',
      }),
    ).id
  })

  it('o teto vale do mês escolhido em diante e troca no mesmo mês', async () => {
    value(await gateway.setBudget(marketId, '2026-11', 80000))
    value(await gateway.setBudget(marketId, '2026-11', 90000))
    const rows = value(await gateway.listBudgets())
    expect(rows).toEqual([{ categoryId: marketId, month: '2026-11', plannedCents: 90000 }])
    expect(effectiveBudgets('2027-01', rows).get(marketId)).toBe(90000)
  })

  it('teto em categoria de receita é recusado', async () => {
    const salary = value(await gateway.listCategories()).find((c) => c.name === 'Salário')
    expect(await gateway.setBudget(salary?.id ?? '', '2026-12', 100)).toEqual({
      ok: false,
      error: 'not_found',
    })
  })

  it('reembolso acima do gasto volta com o erro traduzido', async () => {
    value(
      await gateway.createReimbursement({
        expenseTransactionId: lunchId,
        debtorName: 'Ana',
        amountCents: 4000,
      }),
    )
    expect(
      await gateway.createReimbursement({
        expenseTransactionId: lunchId,
        debtorName: 'Caio',
        amountCents: 8001,
      }),
    ).toEqual({ ok: false, error: 'reimbursement_over_expense' })
  })

  it('a baixa pelo Pix usa a data dele, e desfazer reabre', async () => {
    const [owed] = value(await gateway.listReimbursements())
    if (owed === undefined) throw new Error('reembolso não criado')
    value(await gateway.settleReimbursement(owed.id, { transactionId: pixId }))
    const settled = value(await gateway.listReimbursements())[0]
    expect(settled).toMatchObject({ settledTransactionId: pixId, settledOn: '2026-12-07' })

    value(await gateway.reopenReimbursement(owed.id))
    expect(value(await gateway.listReimbursements())[0]).toMatchObject({
      settledTransactionId: null,
      settledOn: null,
    })
  })

  it('outra pessoa não vê os tetos nem os reembolsos, nem cria sobre o gasto alheio', async () => {
    const other = createSupabaseLedgerGateway(bia.client)
    expect(value(await other.listBudgets())).toEqual([])
    expect(value(await other.listReimbursements())).toEqual([])
    expect(value(await other.listTransactionsByIds([lunchId]))).toEqual([])
    const attempt = await other.createReimbursement({
      expenseTransactionId: lunchId,
      debtorName: 'Bia',
      amountCents: 100,
    })
    expect(attempt.ok).toBe(false)
  })
})
