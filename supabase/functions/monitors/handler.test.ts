import type { AlertDraft } from '../../../packages/core/src/monitors/index.ts'
import { sha256Hex } from '../_shared/sha256.ts'
import { assertEquals, errorCode } from '../_shared/testing.ts'
import {
  createMonitorsHandler,
  type ClaimedAlerts,
  type DeliveryTarget,
  type MonitorStore,
  type MonitorsDeps,
} from './handler.ts'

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

const CHAT = 424242
const TX_A = '4f2c71a2-6a5e-4d92-9b1f-5e6f708192a3'
const TX_B = '503d82b3-7b6f-4ea3-8c20-6f708192a3b4'
const CAT = '614e93c4-8c7f-4fb4-9d31-708192a3b4c5'
const ALERT_1 = '725fa4d5-9d80-4ac5-8e42-8192a3b4c5d6'
const ALERT_2 = '8360b5e6-ae91-4bd6-9f53-92a3b4c5d6e7'

/** Dois avisos prontos para o Telegram: cobrança repetida e gasto fora do normal. */
function claimedFor(): ClaimedAlerts {
  return {
    alerts: [
      {
        id: ALERT_1,
        payload: {
          type: 'duplicate_charge',
          accountId: ACCOUNT,
          amountCents: 5590,
          transactions: [
            { id: TX_A, occurredOn: '2026-12-08' },
            { id: TX_B, occurredOn: '2026-12-09' },
          ],
        },
      },
      {
        id: ALERT_2,
        payload: {
          type: 'unusual_spend',
          transactionId: TX_A,
          categoryId: CAT,
          occurredOn: '2026-12-08',
          amountCents: 48000,
          typicalCents: 12000,
        },
      },
    ],
    categories: { [CAT]: 'Mercado' },
    accounts: { [ACCOUNT]: 'Inter' },
    transactions: { [TX_A]: 'Netflix', [TX_B]: 'Netflix' },
    wishes: {},
  }
}

interface SetupOptions {
  targets?: DeliveryTarget[]
  claimed?: ClaimedAlerts
  sendOk?: boolean
  releaseFails?: boolean
}

function setup(
  overrides: Partial<MonitorsDeps> = {},
  snapshots = new Map<string, unknown>(),
  options: SetupOptions = {},
) {
  const saved: { userId: string; drafts: readonly AlertDraft[] }[] = []
  const logs: string[] = []
  const claims: string[] = []
  const released: { userId: string; ids: readonly string[] }[] = []
  const messages: { chatId: number; text: string; keyboard?: unknown }[] = []
  const store: MonitorStore = {
    listUsers: () => Promise.resolve([...snapshots.keys()]),
    loadSnapshot: (userId) => Promise.resolve(snapshots.get(userId)),
    saveAlerts: (userId, drafts) => {
      saved.push({ userId, drafts })
      return Promise.resolve(drafts.length)
    },
    deliveryTargets: () => Promise.resolve(options.targets ?? []),
    claimTelegramAlerts: (userId) => {
      claims.push(userId)
      return Promise.resolve(
        options.claimed ?? {
          alerts: [],
          categories: {},
          accounts: {},
          transactions: {},
          wishes: {},
        },
      )
    },
    releaseTelegramAlerts: (userId, ids) => {
      if (options.releaseFails === true) return Promise.reject(new Error('banco caiu'))
      released.push({ userId, ids })
      return Promise.resolve()
    },
  }
  const deps: MonitorsDeps = {
    secret: SECRET,
    openStore: () => store,
    // 12:00 em Belém.
    now: () => new Date('2026-12-10T15:00:00Z'),
    log: (message) => logs.push(message),
    notifier: {
      send: (chatId, text, keyboard) => {
        messages.push({ chatId, text, ...(keyboard === undefined ? {} : { keyboard }) })
        return Promise.resolve(options.sendOk ?? true)
      },
    },
    ...overrides,
  }
  return { handler: createMonitorsHandler(deps), saved, logs, claims, released, messages }
}

const NO_DELIVERY = { sent: 0, quiet: 0, failed: 0, stuck: 0 }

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
  assertEquals(await res.json(), {
    ok: true,
    users: 1,
    created: 1,
    failed: 0,
    telegram: NO_DELIVERY,
  })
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
  assertEquals(await res.json(), {
    ok: true,
    users: 2,
    created: 1,
    failed: 1,
    telegram: NO_DELIVERY,
  })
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
  assertEquals(await res.json(), {
    ok: true,
    users: 1,
    created: 0,
    failed: 0,
    telegram: NO_DELIVERY,
  })
  assertEquals(saved.length, 0)
})

const ANA_TARGET: DeliveryTarget = {
  userId: ANA,
  chatId: CHAT,
  quietStart: '22:00',
  quietEnd: '07:00',
}

Deno.test('fora do silêncio, os avisos vão num resumo só para o chat da pessoa', async () => {
  const { handler, claims, messages, released, logs } = setup({}, new Map(), {
    targets: [ANA_TARGET],
    claimed: claimedFor(),
  })
  const res = await handler(call(SECRET))
  const body = (await res.json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 2, quiet: 0, failed: 0, stuck: 0 })
  assertEquals(claims, [ANA])
  assertEquals(released, [])
  assertEquals(messages.length, 1)
  assertEquals(messages[0]?.chatId, CHAT)
  const text = messages[0]?.text ?? ''
  assertEquals(
    text.startsWith('2 avisos dos vigias:\n\nCoruja: Cobrança repetida?\nNetflix de R$ 55,90'),
    true,
  )
  assertEquals(text.includes('Onça: Gasto fora do normal em Mercado'), true)
  // Nada do aviso no log, só contagens.
  const logged = logs.join('\n')
  for (const forbidden of [ANA, String(CHAT), 'Netflix', 'Mercado', '55,90']) {
    assertEquals(logged.includes(forbidden), false, `log sem ${forbidden}`)
  }
})

Deno.test('no horário de silêncio, nem reivindica: os avisos esperam', async () => {
  const { handler, claims, messages } = setup({}, new Map(), {
    targets: [{ ...ANA_TARGET, quietStart: '11:00', quietEnd: '13:00' }],
    claimed: claimedFor(),
  })
  const body = (await (await handler(call(SECRET))).json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 0, quiet: 1, failed: 0, stuck: 0 })
  assertEquals(claims, [])
  assertEquals(messages, [])
})

Deno.test('se o Telegram falhar, os avisos voltam para a fila', async () => {
  const { handler, released } = setup({}, new Map(), {
    targets: [ANA_TARGET],
    claimed: claimedFor(),
    sendOk: false,
  })
  const body = (await (await handler(call(SECRET))).json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 0, quiet: 0, failed: 1, stuck: 0 })
  assertEquals(released, [{ userId: ANA, ids: [ALERT_1, ALERT_2] }])
})

Deno.test('se o envio lançar depois do claim, os avisos também voltam para a fila', async () => {
  const { handler, released } = setup(
    {
      notifier: {
        send: () => Promise.reject(new Error('rede caiu')),
      },
    },
    new Map(),
    { targets: [ANA_TARGET], claimed: claimedFor() },
  )
  const body = (await (await handler(call(SECRET))).json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 0, quiet: 0, failed: 1, stuck: 0 })
  assertEquals(released, [{ userId: ANA, ids: [ALERT_1, ALERT_2] }])
})

Deno.test('se a devolução também falhar, o log conta os presos (sem dado da pessoa)', async () => {
  const { handler, logs } = setup({}, new Map(), {
    targets: [ANA_TARGET],
    claimed: claimedFor(),
    sendOk: false,
    releaseFails: true,
  })
  const body = (await (await handler(call(SECRET))).json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 0, quiet: 0, failed: 1, stuck: 1 })
  const stuckLog = logs.find((l) => l.includes('avisos presos'))
  assertEquals(stuckLog?.startsWith('monitors: telegram 1 pessoas'), true)
  const logged = logs.join('\n')
  for (const forbidden of [ANA, String(CHAT), ALERT_1, ALERT_2, 'Netflix']) {
    assertEquals(logged.includes(forbidden), false, `log sem ${forbidden}`)
  }
})

Deno.test('aviso com payload quebrado não vai ao Telegram; os outros vão', async () => {
  const claimed = claimedFor()
  claimed.alerts.push({ id: '9471c6f7-bfa2-4ce7-a064-a3b4c5d6e7f8', payload: { type: 'nada' } })
  const { handler, messages } = setup({}, new Map(), { targets: [ANA_TARGET], claimed })
  const body = (await (await handler(call(SECRET))).json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 2, quiet: 0, failed: 0, stuck: 0 })
  assertEquals(messages[0]?.text.startsWith('2 avisos dos vigias:'), true)
})

Deno.test('sem TELEGRAM_BOT_TOKEN, a entrega é pulada e a rodada segue', async () => {
  const { handler, saved, claims, logs } = setup(
    { notifier: null },
    new Map([[ANA, snapshot('Netflix')]]),
    { targets: [ANA_TARGET], claimed: claimedFor() },
  )
  const body = (await (await handler(call(SECRET))).json()) as { created: number }
  assertEquals(body.created, 1)
  assertEquals(saved.length, 1)
  assertEquals(claims, [])
  assertEquals(
    logs.some((l) => l.includes('entrega pelo Telegram pulada')),
    true,
  )
})

const WISH = 'a582d7a8-c0b3-4df8-b175-b4c5d6e7f809'
const ALERT_WISH = 'b693e8b9-d1c4-4e09-8286-c5d6e7f8091a'

function claimedWithWish(): ClaimedAlerts {
  const claimed = claimedFor()
  claimed.alerts.push({
    id: ALERT_WISH,
    payload: { type: 'wish_check', wishId: WISH, amountCents: 30000, remindOn: '2026-12-10' },
  })
  claimed.wishes = { [WISH]: 'fone' }
  return claimed
}

Deno.test('o lembrete da geladeira vai sozinho, com os botões; o resto vai no resumo', async () => {
  const { handler, messages, released } = setup({}, new Map(), {
    targets: [ANA_TARGET],
    claimed: claimedWithWish(),
  })
  const body = (await (await handler(call(SECRET))).json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 3, quiet: 0, failed: 0, stuck: 0 })
  assertEquals(released, [])
  assertEquals(messages.length, 2)
  const wish = messages[0]
  assertEquals(wish?.text.includes('Fone de R$ 300,00 está esperando a sua decisão'), true)
  const buttons = JSON.stringify(wish?.keyboard)
  for (const label of ['Ainda quero', 'Desisti', 'Comprei']) {
    assertEquals(buttons.includes(label), true, `botão ${label}`)
  }
  assertEquals(messages[1]?.text.startsWith('2 avisos dos vigias:'), true)
  assertEquals(messages[1]?.keyboard, undefined)
})

Deno.test('se só o resumo falhar, só os avisos dele voltam para a fila', async () => {
  let calls = 0
  const { handler, released } = setup(
    {
      notifier: {
        send: () => {
          calls += 1
          return Promise.resolve(calls === 1)
        },
      },
    },
    new Map(),
    { targets: [ANA_TARGET], claimed: claimedWithWish() },
  )
  const body = (await (await handler(call(SECRET))).json()) as { telegram: unknown }
  assertEquals(body.telegram, { sent: 0, quiet: 0, failed: 1, stuck: 0 })
  assertEquals(released, [{ userId: ANA, ids: [ALERT_1, ALERT_2] }])
})

Deno.test('o Boto avisa do aumento, e a série ignorada (em hash) fica quieta', async () => {
  const BOTO = '9471c6f7-bfa2-4ce7-8a64-a3b4c5d6e7f8'
  const ids = [
    'a582d708-c0b3-4df8-9b75-b4c5d6e7f809',
    'b693e819-d1c4-4e09-8c86-c5d6e7f8091a',
    'c7a4f92a-e2d5-4f1a-9d97-d6e7f8091a2b',
  ]
  const spotify = (id: string, occurredOn: string, cents: number) => ({
    id,
    accountId: ACCOUNT,
    categoryId: null,
    amountCents: -cents,
    occurredOn,
    transferId: null,
    installmentGroupId: null,
    description: 'PG *SPOTIFY',
  })
  const base = {
    firstActivity: '2026-10-01',
    categories: [],
    transactions: [
      spotify(ids[0] ?? '', '2026-10-05', 2190),
      spotify(ids[1] ?? '', '2026-11-05', 2190),
      spotify(ids[2] ?? '', '2026-12-05', 2390),
    ],
    budgets: [],
    reimbursements: [],
    rules: [{ id: BOTO, monitorKey: 'recurring_change', dayOfMonth: null, localTime: '08:00' }],
  }
  const loud = setup({}, new Map([[ANA, base]]))
  await loud.handler(call(SECRET))
  assertEquals(loud.saved[0]?.drafts[0]?.dedupeKey, `rprice:${ids[2] ?? ''}`)

  const hash = await sha256Hex(`series-v1|${ANA}|spotify`)
  const ignored = {
    ...base,
    recurringSeries: [
      {
        id: 'd8b50a3b-f3e6-4a2b-8ea8-e7f8091a2b3c',
        seriesKey: hash,
        cadence: 'monthly',
        status: 'ignored',
        anchorOn: null,
        amountCents: null,
        transactionId: null,
      },
    ],
  }
  const quiet = setup({}, new Map([[ANA, ignored]]))
  await quiet.handler(call(SECRET))
  assertEquals(quiet.saved, [])
})
