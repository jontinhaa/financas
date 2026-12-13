/**
 * Vigias contra o Supabase local (ADR 0009 e 0017): a função monitors, chamada
 * como o pg_cron chama, lê o retrato pelo banco, roda o core e grava o aviso
 * uma vez só. A pessoa lê pelo adaptador real do app; outra pessoa não vê.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import type { LedgerGateway } from '../../apps/web/src/features/ledger/data/ledgerGateway.ts'
import { createSupabaseLedgerGateway } from '../../apps/web/src/features/ledger/data/supabaseLedgerGateway.ts'
import { addDays, BUILTIN_MONITOR_KEYS, toLocalDate } from '../../packages/core/src/index.ts'
import { createReadyUser, env, newClient, type ReadyUser } from './support.ts'

/** O mesmo do supabase/config.jsonc e do seed.sql: só do ambiente local. */
const LOCAL_MONITORS_SECRET = 'local-only-monitors-secret' // gitleaks:allow

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

async function runMonitors(secret: string | null) {
  const headers: Record<string, string> = {
    apikey: env.publishableKey,
    'Content-Type': 'application/json',
  }
  if (secret !== null) headers['x-monitors-secret'] = secret
  const res = await fetch(`${env.url}/functions/v1/monitors`, {
    method: 'POST',
    headers,
    body: '{}',
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe('vigias pela função monitors', () => {
  let ana: ReadyUser
  let bia: ReadyUser
  let gateway: LedgerGateway

  beforeAll(async () => {
    ana = await createReadyUser('vigias-a')
    bia = await createReadyUser('vigias-b')
    gateway = createSupabaseLedgerGateway(ana.client)
    const accountId = value(
      await gateway.createAccount({
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    ).id
    const today = toLocalDate(new Date())
    for (const occurredOn of [addDays(today, -1), today]) {
      value(
        await gateway.createTransaction({
          accountId,
          categoryId: null,
          amountCents: -5590,
          occurredOn,
          description: 'Streaming fictício',
        }),
      )
    }
  })

  it('sem o segredo certo, recusa', async () => {
    expect((await runMonitors(null)).status).toBe(401)
    expect((await runMonitors('segredo-errado-de-teste')).status).toBe(401)
  })

  it('a Coruja avisa da cobrança repetida uma vez só, mesmo rodando de novo', async () => {
    const first = await runMonitors(LOCAL_MONITORS_SECRET)
    expect(first.status).toBe(200)
    expect(first.body.failed).toBe(0)
    await runMonitors(LOCAL_MONITORS_SECRET)

    const alerts = value(await gateway.listAlerts(50))
    const duplicates = alerts.filter((a) => a.monitorKey === 'duplicate_charge')
    expect(duplicates).toHaveLength(1)
    expect(duplicates[0]?.payload).toMatchObject({ type: 'duplicate_charge', amountCents: 5590 })
    expect(value(await gateway.countUnreadAlerts())).toBe(alerts.length)

    value(await gateway.markAlertsRead(alerts.map((a) => a.id)))
    expect(value(await gateway.countUnreadAlerts())).toBe(0)
  })

  it('outra pessoa não vê o aviso, e ninguém lê o retrato pela API', async () => {
    const other = value(await createSupabaseLedgerGateway(bia.client).listAlerts(50))
    expect(other).toEqual([])

    const snapshot = await ana.client.rpc('monitor_snapshot', {
      // Qualquer id: a chamada tem de ser negada antes de olhar o argumento.
      p_user_id: '00000000-0000-4000-8000-000000000000',
      p_from: '2026-01-01',
      p_until: '2027-01-01',
    })
    expect(snapshot.error?.code).toBe('42501')
    const anonymous = await newClient().rpc('monitor_users')
    expect(anonymous.error).not.toBeNull()
  })

  it('o aviso dispensado não volta na rodada seguinte', async () => {
    const before = value(await gateway.listAlerts(50))
    const duplicate = before.find((a) => a.monitorKey === 'duplicate_charge')
    if (duplicate === undefined) throw new Error('aviso não encontrado')
    value(await gateway.dismissAlert(duplicate.id))

    expect((await runMonitors(LOCAL_MONITORS_SECRET)).status).toBe(200)
    const after = value(await gateway.listAlerts(50))
    expect(after.some((a) => a.monitorKey === 'duplicate_charge')).toBe(false)

    // A linha que fica como trava não guarda mais o conteúdo.
    const { data } = await ana.client.from('alerts').select('payload').eq('id', duplicate.id)
    expect(data).toEqual([{ payload: {} }])
  })

  it('desligar o vigia vale pelo adaptador real', async () => {
    const monitors = value(await gateway.listMonitors())
    expect(monitors).toHaveLength(BUILTIN_MONITOR_KEYS.length)
    const coruja = monitors.find((m) => m.monitorKey === 'duplicate_charge')
    if (coruja === undefined) throw new Error('vigia não encontrado')
    value(await gateway.setMonitorEnabled(coruja.id, false))
    const after = value(await gateway.listMonitors())
    expect(after.find((m) => m.id === coruja.id)?.enabled).toBe(false)
  })
})
