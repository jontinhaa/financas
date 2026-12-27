/**
 * Contas, categorias e lançamentos pelo adaptador real do app
 * (supabaseLedgerGateway), contra o Supabase local: confere a tradução dos
 * erros do banco, a paginação acima do teto de 1000 linhas do PostgREST e o
 * isolamento entre duas pessoas.
 */
import { balancesByAccount } from '../../packages/core/src/index.ts'
import { beforeAll, describe, expect, it } from 'vitest'

import { createSupabaseLedgerGateway } from '@financas/app-data/ledger/data/supabaseLedgerGateway.ts'
import type { LedgerGateway } from '@financas/app-data/ledger/data/ledgerGateway.ts'
import { createReadyUser, sql, type ReadyUser } from './support.ts'

function gatewayFor(user: ReadyUser): LedgerGateway {
  return createSupabaseLedgerGateway(user.client)
}

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

/** Para as operações que não devolvem nada: só confere que deram certo. */
function succeeded(result: { ok: true } | { ok: false; error: string }): void {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
}

describe('lançamentos pelo adaptador real', () => {
  let ana: ReadyUser
  let gateway: LedgerGateway

  beforeAll(async () => {
    ana = await createReadyUser('lancamentos')
    gateway = gatewayFor(ana)
  })

  it('conta: cria, recusa nome repetido e guarda o saldo inicial', async () => {
    const created = value(
      await gateway.createAccount({
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: -1234,
        card: null,
      }),
    )
    expect(created).toMatchObject({ name: 'Inter', kind: 'checking', openingBalanceCents: -1234 })

    const again = await gateway.createAccount({
      name: 'INTER',
      kind: 'savings',
      openingBalanceCents: 0,
      card: null,
    })
    expect(again).toEqual({ ok: false, error: 'duplicate_account' })
  })

  it('categoria: traduz neta e mistura de tipos do trigger', async () => {
    const categories = value(await gateway.listCategories())
    expect(categories).toHaveLength(15)
    const food = categories.find((c) => c.name === 'Alimentação')
    const salary = categories.find((c) => c.name === 'Salário')
    if (food === undefined || salary === undefined) throw new Error('categorias padrão faltando')

    const delivery = value(
      await gateway.createCategory({ name: 'Delivery', kind: 'expense', parentId: food.id }),
    )
    expect(
      await gateway.createCategory({ name: 'Pizza', kind: 'expense', parentId: delivery.id }),
    ).toEqual({ ok: false, error: 'category_depth' })
    expect(
      await gateway.createCategory({ name: 'Bônus', kind: 'income', parentId: food.id }),
    ).toEqual({ ok: false, error: 'category_kind' })
    expect(
      await gateway.updateCategory(delivery.id, { name: 'Delivery', parentId: salary.id }),
    ).toEqual({ ok: false, error: 'category_kind' })
    expect(
      await gateway.createCategory({ name: 'mercado', kind: 'expense', parentId: null }),
    ).toEqual({ ok: false, error: 'duplicate_category' })
  })

  it('lançamento: cria, lê, edita, lista no mês e exclui', async () => {
    const account = value(
      await gateway.createAccount({
        name: 'Carteira',
        kind: 'cash',
        openingBalanceCents: 0,
        card: null,
      }),
    )
    const created = value(
      await gateway.createTransaction({
        accountId: account.id,
        categoryId: null,
        amountCents: -3250,
        occurredOn: '2026-11-30',
        description: 'Almoço',
      }),
    )
    expect(created).toMatchObject({ source: 'manual', status: 'confirmed', amountCents: -3250 })

    succeeded(
      await gateway.updateTransaction(created.id, {
        accountId: account.id,
        categoryId: null,
        amountCents: -4000,
        occurredOn: '2026-12-01',
        description: 'Almoço',
      }),
    )
    expect(value(await gateway.getTransaction(created.id)).amountCents).toBe(-4000)
    expect(value(await gateway.listMonthTransactions('2026-11'))).toHaveLength(0)
    expect(value(await gateway.listMonthTransactions('2026-12')).map((t) => t.id)).toEqual([
      created.id,
    ])

    // Conta com lançamento não sai; sem lançamento, sai.
    expect(await gateway.deleteAccount(account.id)).toEqual({
      ok: false,
      error: 'account_has_transactions',
    })
    succeeded(await gateway.deleteTransaction(created.id))
    expect(await gateway.getTransaction(created.id)).toEqual({ ok: false, error: 'not_found' })
    succeeded(await gateway.deleteAccount(account.id))
  })

  it('o banco recusa valor zero mesmo que o navegador seja burlado', async () => {
    const account = value(
      await gateway.createAccount({
        name: 'Teste zero',
        kind: 'cash',
        openingBalanceCents: 0,
        card: null,
      }),
    )
    const result = await gateway.createTransaction({
      accountId: account.id,
      categoryId: null,
      amountCents: 0,
      occurredOn: '2026-12-01',
      description: 'Zero',
    })
    expect(result).toEqual({ ok: false, error: 'invalid_input' })
  })

  it('lê mais de 1000 lançamentos em páginas: o saldo não corta em silêncio', async () => {
    const account = value(
      await gateway.createAccount({
        name: 'Muitos',
        kind: 'checking',
        openingBalanceCents: 100,
        card: null,
      }),
    )
    // 1.205 lançamentos de -R$ 1,00 em dezembro, gravados direto no banco.
    await sql(`
      insert into public.transactions (user_id, account_id, amount_cents, occurred_on, description)
      select a.user_id, a.id, -100, date '2026-12-01' + (g % 28), 'Gasto ' || g
      from public.accounts a, generate_series(1, 1205) g
      where a.id = '${account.id}'
    `)

    const amounts = value(await gateway.listAllAmounts('2199-12-31')).filter(
      (r) => r.accountId === account.id,
    )
    expect(amounts).toHaveLength(1205)
    const balances = balancesByAccount([{ id: account.id, openingBalanceCents: 100 }], amounts)
    expect(balances.get(account.id)).toBe(100 - 120500)

    // O saldo até um dia não conta o que está marcado para depois dele.
    const firstDay = value(await gateway.listAllAmounts('2026-12-01')).filter(
      (r) => r.accountId === account.id,
    )
    expect(firstDay.length).toBeGreaterThan(0)
    expect(firstDay.length).toBeLessThan(1205)

    const december = value(await gateway.listMonthTransactions('2026-12'))
    expect(december.filter((t) => t.accountId === account.id)).toHaveLength(1205)
    // Do mais recente para o mais antigo.
    const newest = december[0]?.occurredOn ?? ''
    const oldest = december.at(-1)?.occurredOn ?? ''
    expect(newest >= oldest).toBe(true)
  })

  it('outra pessoa não lê, não altera e não apaga nada da primeira', async () => {
    const bia = await createReadyUser('lancamentos-b')
    const other = gatewayFor(bia)
    const [anaAccount] = value(await gateway.listAccounts())
    if (anaAccount === undefined) throw new Error('Ana deveria ter contas')

    expect(value(await other.listAccounts())).toEqual([])
    expect(value(await other.listAllAmounts('2199-12-31'))).toEqual([])
    expect(
      await other.updateAccount(anaAccount.id, {
        name: 'Hackeada',
        kind: 'cash',
        openingBalanceCents: 0,
        card: null,
      }),
    ).toEqual({ ok: false, error: 'not_found' })
    expect(await other.deleteAccount(anaAccount.id)).toEqual({ ok: false, error: 'not_found' })
    // Lançar na conta da Ana: a FK composta recusa.
    expect(
      await other.createTransaction({
        accountId: anaAccount.id,
        categoryId: null,
        amountCents: -100,
        occurredOn: '2026-12-01',
        description: 'Invasão',
      }),
    ).toEqual({ ok: false, error: 'not_found' })
    expect(value(await gateway.listAccounts()).find((a) => a.id === anaAccount.id)?.name).toBe(
      anaAccount.name,
    )
  })
})
