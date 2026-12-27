import { toLocalDate } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../../testing/fakeLedgerGateway.ts'
import { fieldsOf, loadPlans } from './loadPlans.ts'

const TODAY = '2026-12-20'

/** Seis meses de salário e de gasto, com dinheiro parado na conta. */
function world() {
  const gateway = new FakeLedgerGateway()
  const account = gateway.addAccount({ name: 'Conta Norte', openingBalanceCents: 2_000_000 })
  for (const month of ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
    gateway.addTransaction({
      accountId: account.id,
      amountCents: 500_000,
      occurredOn: `${month}-05`,
      description: 'Salário',
    })
    gateway.addTransaction({
      accountId: account.id,
      amountCents: -300_000,
      occurredOn: `${month}-10`,
      description: 'Contas do mês',
    })
  }
  const load = async () => {
    const result = await loadPlans(gateway, {
      accounts: gateway.accounts,
      categories: gateway.categories,
      today: TODAY,
    })
    if (!result.ok) throw new Error(result.error)
    return result.value
  }
  return { gateway, load }
}

/** O id é escolhido aqui, para o teste poder citá-lo. */
async function addWish(gateway: FakeLedgerGateway, id: string, title: string, amountCents: number) {
  await gateway.createWish({ title, amountCents, installmentCount: null, accountId: null })
  const made = gateway.wishes.at(-1)
  if (made === undefined) throw new Error('desejo recusado')
  made.id = id
}

const WISH = { id: 'w1', title: 'Fone', amountCents: 40_000 }

describe('loadPlans', () => {
  it('desejo da geladeira sem detalhes já ganha resposta', async () => {
    const { gateway, load } = world()
    await addWish(gateway, 'w1', 'Fone', 40_000)
    const plans = await load()
    expect(plans.items).toHaveLength(1)
    expect(plans.items[0]?.evaluation.verdict).toBe('buy_now')
    expect(plans.items[0]?.change).toBeNull()
  })

  it('guarda e relê os mesmos campos, e o depósito entra como separado', async () => {
    const { gateway, load } = world()
    await addWish(gateway, 'w1', 'Fone', 40_000)
    const [item] = (await load()).items
    if (item === undefined) throw new Error('sem plano')
    const fields = {
      ...fieldsOf(item.input),
      targetMonth: '2027-03-01',
      targetIsFirm: true,
      chosenMonthlyCents: 10_000,
    }
    await gateway.updatePlan(WISH, fields)
    await gateway.addPlanDeposit({ id: 'd1', wishId: 'w1', amountCents: 15_000, happenedOn: TODAY })
    const [again] = (await load()).items
    expect(again === undefined ? null : fieldsOf(again.input)).toEqual(fields)
    expect(again?.input.depositedCents).toBe(15_000)
    expect(again?.deposits.map((d) => d.id)).toEqual(['d1'])
  })

  it('servidor sem os planos ainda: os desejos respondem mesmo assim', async () => {
    const { gateway, load } = world()
    gateway.planBook.available = false
    const saved = await gateway.createPlan(WISH, {
      kind: 'generic',
      priority: 1,
      priceSource: 'typed',
      priceAsOf: TODAY,
      targetMonth: null,
      targetIsFirm: false,
      tradeInCents: 0,
      savedElsewhereCents: 0,
      chosenMonthlyCents: null,
      details: {},
      offers: [],
    })
    expect(saved).toEqual({ ok: true, value: { details: false } })
    const plans = await load()
    expect(plans.available).toBe(false)
    expect(plans.items.map((i) => i.wish.title)).toEqual(['Fone'])
    expect(
      await gateway.addPlanDeposit({ id: 'd', wishId: 'w1', amountCents: 1, happenedOn: TODAY }),
    ).toEqual({ ok: false, error: 'not_available' })
  })

  it('retrato de outra versão ou estragado não derruba a tela', async () => {
    const { gateway, load } = world()
    await addWish(gateway, 'w1', 'Fone', 40_000)
    const [item] = (await load()).items
    if (item === undefined || item.snapshot === null) throw new Error('sem retrato')
    await gateway.updatePlan(WISH, fieldsOf(item.input))
    await gateway.savePlanSnapshot('w1', item.snapshot)
    expect((await load()).items[0]?.change?.kind).toBe('same')
    const row = gateway.planBook.plans.find((p) => p.wishId === 'w1')
    if (row !== undefined) row.lastSnapshot = { qualquer: 'coisa' }
    expect((await load()).items[0]?.change).toBeNull()
  })

  it('comprado sai da lista e fica nos decididos', async () => {
    const { gateway, load } = world()
    await addWish(gateway, 'w1', 'Fone', 40_000)
    await gateway.setWishStatus('w1', 'bought')
    const plans = await load()
    expect(plans.items).toEqual([])
    expect(plans.decided.map((w) => w.id)).toEqual(['w1'])
  })
})

it('o dia de hoje não entra escondido nas contas', () => {
  expect(toLocalDate(new Date('2026-12-21T01:00:00Z'))).toBe('2026-12-20')
})
