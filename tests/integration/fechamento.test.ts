/**
 * Fechamento e cobrar com Pix contra o Supabase local (ADR 0028): a chave
 * Pix fica só com a dona, os tetos entram tudo ou nada, a meta e o foco são
 * um por mês, e o Pirarucu avisa pela rodada real quando o foco passa.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import type { LedgerGateway } from '../../apps/web/src/features/ledger/data/ledgerGateway.ts'
import { createSupabaseLedgerGateway } from '../../apps/web/src/features/ledger/data/supabaseLedgerGateway.ts'
import { monthOf, toLocalDate } from '../../packages/core/src/index.ts'
import { createReadyUser, env, type ReadyUser } from './support.ts'

const LOCAL_MONITORS_SECRET = 'local-only-monitors-secret' // gitleaks:allow

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

async function runMonitors() {
  const res = await fetch(`${env.url}/functions/v1/monitors`, {
    method: 'POST',
    headers: {
      apikey: env.publishableKey,
      'Content-Type': 'application/json',
      'x-monitors-secret': LOCAL_MONITORS_SECRET,
    },
    body: '{}',
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe('fechamento do mês e cobrar com Pix', () => {
  let ana: ReadyUser
  let bia: ReadyUser
  let anaGateway: LedgerGateway
  let biaGateway: LedgerGateway
  let deliveryId: string
  const today = toLocalDate(new Date())
  const month = monthOf(today)

  beforeAll(async () => {
    ana = await createReadyUser('fecha-a')
    bia = await createReadyUser('fecha-b')
    anaGateway = createSupabaseLedgerGateway(ana.client)
    biaGateway = createSupabaseLedgerGateway(bia.client)
    deliveryId = value(
      await anaGateway.createCategory({ name: 'Delivery', kind: 'expense', parentId: null }),
    ).id
    const accountId = value(
      await anaGateway.createAccount({
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    ).id
    for (const cents of [4500, 3800]) {
      value(
        await anaGateway.createTransaction({
          accountId,
          categoryId: deliveryId,
          amountCents: -cents,
          occurredOn: today,
          description: 'PEDIDO FICTICIO',
        }),
      )
    }
  })

  it('a chave Pix fica só com a dona e some quando ela apaga', async () => {
    const pix = { key: 'ana@exemplo.com', name: 'ANA TESTE', city: 'BELEM' }
    value(await anaGateway.setPixProfile(pix))
    expect(value(await anaGateway.getPixProfile())).toEqual(pix)
    expect(value(await biaGateway.getPixProfile())).toBeNull()

    value(await anaGateway.setPixProfile(null))
    expect(value(await anaGateway.getPixProfile())).toBeNull()
  })

  it('a meta e o foco são um por mês, e a outra pessoa não vê', async () => {
    const goal = value(await anaGateway.createGoal('Reserva'))
    value(await anaGateway.setMonthGoal(goal.id, month, 10_000))
    value(await anaGateway.setMonthGoal(goal.id, month, 25_000))
    expect(value(await anaGateway.getGoalAllocation(month))?.amountCents).toBe(25_000)
    expect(value(await biaGateway.getGoalAllocation(month))).toBeNull()
    expect(value(await biaGateway.listGoals())).toEqual([])

    value(await anaGateway.setBudgets(month, [{ categoryId: deliveryId, plannedCents: 20_000 }]))
    // Categoria de outra pessoa: nada entra.
    expect(
      (await biaGateway.setBudgets(month, [{ categoryId: deliveryId, plannedCents: 1 }])).ok,
    ).toBe(false)

    value(await anaGateway.setMonthFocus(month, deliveryId, 3))
    value(await anaGateway.setMonthFocus(month, deliveryId, 1))
    expect(value(await anaGateway.getMonthFocus(month))).toMatchObject({
      month,
      categoryId: deliveryId,
      maxCount: 1,
    })
    expect(value(await biaGateway.getMonthFocus(month))).toBeNull()
  })

  it('o Pirarucu avisa quando o foco passa, sem repetir na rodada seguinte', async () => {
    const first = await runMonitors()
    expect(first.status).toBe(200)
    expect(first.body.failed).toBe(0)

    const alerts = value(await anaGateway.listAlerts(50)).filter(
      (a) => a.monitorKey === 'month_focus',
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]?.payload).toMatchObject({
      type: 'month_focus',
      month,
      categoryId: deliveryId,
      count: 2,
      maxCount: 1,
      spentCents: 8300,
      stage: 'over',
    })

    await runMonitors()
    expect(
      value(await anaGateway.listAlerts(50)).filter((a) => a.monitorKey === 'month_focus'),
    ).toHaveLength(1)
    expect(value(await biaGateway.listAlerts(50)).some((a) => a.monitorKey === 'month_focus')).toBe(
      false,
    )
  })
})
