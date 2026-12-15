/**
 * Contas que voltam e Raio-X contra o Supabase local (ADR 0027): o hash da
 * chave feito no app casa com o feito na função monitors (Deno), a série
 * ignorada fica quieta, e o Boto e o Morcego avisam pela rodada real.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import type { LedgerGateway } from '../../apps/web/src/features/ledger/data/ledgerGateway.ts'
import { createSupabaseLedgerGateway } from '../../apps/web/src/features/ledger/data/supabaseLedgerGateway.ts'
import { addDays, toLocalDate } from '../../packages/core/src/index.ts'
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

/** Assinatura fictícia todo mês há 4 meses, com aumento na última, e uma tarifa hoje. */
async function withSpotify(gateway: LedgerGateway) {
  const accountId = value(
    await gateway.createAccount({
      name: 'Inter',
      kind: 'checking',
      openingBalanceCents: 0,
      card: null,
    }),
  ).id
  const today = toLocalDate(new Date())
  for (const [back, cents] of [
    [-90, 2190],
    [-60, 2190],
    [-30, 2190],
    [0, 2390],
  ] as const) {
    value(
      await gateway.createTransaction({
        accountId,
        categoryId: null,
        amountCents: -cents,
        occurredOn: addDays(today, back),
        description: 'PG *STREAMING FICTICIO',
      }),
    )
  }
  value(
    await gateway.createTransaction({
      accountId,
      categoryId: null,
      amountCents: -1290,
      occurredOn: today,
      description: 'TARIFA PACOTE SERVICOS',
    }),
  )
}

describe('contas que voltam pela função monitors', () => {
  let ana: ReadyUser
  let bia: ReadyUser
  let anaGateway: LedgerGateway
  let biaGateway: LedgerGateway

  beforeAll(async () => {
    ana = await createReadyUser('contas-a')
    bia = await createReadyUser('contas-b')
    anaGateway = createSupabaseLedgerGateway(ana.client)
    biaGateway = createSupabaseLedgerGateway(bia.client)
    await withSpotify(anaGateway)
    await withSpotify(biaGateway)
    // B ignora a série antes da rodada: o hash do app tem de casar com o do servidor.
    value(
      await biaGateway.createSeriesDecision({
        seriesKey: 'streaming ficticio',
        cadence: 'monthly',
        status: 'ignored',
        anchorOn: null,
        amountCents: null,
        transactionId: null,
      }),
    )
  })

  it('o Boto avisa do aumento, o Morcego da tarifa, e a série ignorada fica quieta', async () => {
    const run = await runMonitors()
    expect(run.status).toBe(200)
    expect(run.body.failed).toBe(0)

    const anaAlerts = value(await anaGateway.listAlerts(50))
    expect(anaAlerts.find((a) => a.monitorKey === 'recurring_change')?.payload).toMatchObject({
      type: 'recurring_change',
      change: 'price',
      amountCents: 2390,
      previousAmountCents: 2190,
    })
    expect(anaAlerts.find((a) => a.monitorKey === 'fee_spotted')?.payload).toMatchObject({
      type: 'fee_spotted',
      kind: 'fee',
      amountCents: 1290,
    })

    const biaAlerts = value(await biaGateway.listAlerts(50))
    expect(biaAlerts.some((a) => a.monitorKey === 'recurring_change')).toBe(false)
    expect(biaAlerts.some((a) => a.monitorKey === 'fee_spotted')).toBe(true)
  })

  it('a decisão guarda só o hash, e outra pessoa não vê nem apaga', async () => {
    const [mine] = value(await biaGateway.listSeriesDecisions())
    expect(mine?.seriesKey).toMatch(/^[0-9a-f]{64}$/)
    expect(mine?.seriesKey).toBe(value(await biaGateway.hashSeriesKey('streaming ficticio')))
    // O mesmo texto dá outro hash para outra pessoa.
    expect(value(await anaGateway.hashSeriesKey('streaming ficticio'))).not.toBe(mine?.seriesKey)

    expect(value(await anaGateway.listSeriesDecisions())).toEqual([])
    if (mine === undefined) throw new Error('decisão não encontrada')
    expect(await anaGateway.deleteSeriesDecision(mine.id)).toEqual({
      ok: false,
      error: 'not_found',
    })
    value(await biaGateway.deleteSeriesDecision(mine.id))
    expect(value(await biaGateway.listSeriesDecisions())).toEqual([])
  })
})
