import type { AlertDraft } from '../../../packages/core/src/monitors/index.ts'
import { assertEquals, errorCode } from '../_shared/testing.ts'
import { createMonitorsHandler, type MonitorStore, type MonitorsDeps } from './handler.ts'

const SECRET = 'segredo-de-teste-com-tamanho'
const ANA = '0b8f3d6e-2c1a-4f5e-9d7b-1a2b3c4d5e6f'
const BIA = '1c9f4e7f-3d2b-4a6f-8e8c-2b3c4d5e6f70'
const ACCOUNT = '2d0a5f80-4e3c-4b70-9f9d-3c4d5e6f7081'
const RULE = '3e1b6091-5f4d-4c81-8a0e-4d5e6f708192'

function snapshot(description: string) {
  const charge = (id: string, occurredOn: string) => ({
    id,
    accountId: ACCOUNT,
    categoryId: null,
    amountCents: -5590,
    occurredOn,
    transferId: null,
    installmentGroupId: null,
    description,
  })
  return {
    firstActivity: '2026-12-01',
    categories: [],
    transactions: [
      charge('4f2c71a2-6a5e-4d92-9b1f-5e6f708192a3', '2026-12-08'),
      charge('503d82b3-7b6f-4ea3-8c20-6f708192a3b4', '2026-12-09'),
    ],
    budgets: [],
    reimbursements: [],
    rules: [{ id: RULE, monitorKey: 'duplicate_charge', dayOfMonth: null, localTime: '08:00' }],
  }
}

function setup(overrides: Partial<MonitorsDeps> = {}, snapshots = new Map<string, unknown>()) {
  const saved: { userId: string; drafts: readonly AlertDraft[] }[] = []
  const logs: string[] = []
  const store: MonitorStore = {
    listUsers: () => Promise.resolve([...snapshots.keys()]),
    loadSnapshot: (userId) => Promise.resolve(snapshots.get(userId)),
    saveAlerts: (userId, drafts) => {
      saved.push({ userId, drafts })
      return Promise.resolve(drafts.length)
    },
  }
  const deps: MonitorsDeps = {
    secret: SECRET,
    openStore: () => store,
    now: () => new Date('2026-12-10T15:00:00Z'),
    log: (message) => logs.push(message),
    ...overrides,
  }
  return { handler: createMonitorsHandler(deps), saved, logs }
}

function call(secret: string | null, method = 'POST'): Request {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (secret !== null) headers.set('x-monitors-secret', secret)
  return new Request('http://localhost/monitors', {
    method,
    headers,
    body: method === 'POST' ? '{}' : null,
  })
}

Deno.test('com o segredo, roda os vigias e grava os avisos de cada pessoa', async () => {
  const { handler, saved } = setup({}, new Map([[ANA, snapshot('Netflix')]]))
  const res = await handler(call(SECRET))
  assertEquals(res.status, 200)
  assertEquals(await res.json(), { ok: true, users: 1, created: 1, failed: 0 })
  assertEquals(saved.length, 1)
  assertEquals(saved[0]?.userId, ANA)
  assertEquals(saved[0]?.drafts[0]?.monitorKey, 'duplicate_charge')
})

Deno.test('sem segredo ou com segredo errado, recusa sem rodar nada', async () => {
  const { handler, saved } = setup({}, new Map([[ANA, snapshot('Netflix')]]))
  assertEquals(await errorCode(await handler(call(null))), 'unauthorized')
  assertEquals(await errorCode(await handler(call(`${SECRET}x`))), 'unauthorized')
  assertEquals(await errorCode(await handler(call(SECRET, 'GET'))), 'method_not_allowed')
  assertEquals(saved.length, 0)
})

Deno.test('sem MONITORS_SECRET configurado (ou curto demais), falha fechada', async () => {
  for (const secret of [undefined, 'curto']) {
    const { handler, saved } = setup({ secret }, new Map([[ANA, snapshot('Netflix')]]))
    const res = await handler(call(secret ?? ''))
    assertEquals(await errorCode(res), 'internal')
    assertEquals(saved.length, 0)
  }
})

Deno.test('a falha de uma pessoa não derruba as outras, e o log só tem contagens', async () => {
  const snapshots = new Map<string, unknown>([
    [BIA, { quebrado: true }],
    [ANA, snapshot('Assinatura Secreta')],
  ])
  const { handler, saved, logs } = setup({}, snapshots)
  const res = await handler(call(SECRET))
  assertEquals(await res.json(), { ok: true, users: 2, created: 1, failed: 1 })
  assertEquals(
    saved.map((s) => s.userId),
    [ANA],
  )
  const text = logs.join('\n')
  for (const forbidden of [ANA, BIA, ACCOUNT, 'Secreta', '5590']) {
    assertEquals(text.includes(forbidden), false, `log sem ${forbidden}`)
  }
})

Deno.test('sem aviso novo, não chama a gravação', async () => {
  const quiet = { ...snapshot('Netflix'), transactions: [] }
  const { handler, saved } = setup({}, new Map([[ANA, quiet]]))
  const res = await handler(call(SECRET))
  assertEquals(await res.json(), { ok: true, users: 1, created: 0, failed: 0 })
  assertEquals(saved.length, 0)
})
