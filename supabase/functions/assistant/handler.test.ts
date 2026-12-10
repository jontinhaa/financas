import { createLlmRouter } from '../_shared/llm/router.ts'
import { assertEquals, claims, errorCode, ORIGIN, post } from '../_shared/testing.ts'
import { createAssistantHandler, type AiGate } from './handler.ts'

const ENTRY = {
  understood: true,
  kind: 'expense',
  amountText: '32',
  description: 'Almoço',
  accountHint: 'inter',
  dateHint: 'ontem',
}

function setup(
  opts: { gate?: AiGate; aal?: 'aal1' | 'aal2'; providers?: number; reply?: unknown } = {},
) {
  const bodies: Record<string, unknown>[] = []
  const gates: string[] = []
  const fetch = ((_input: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
    return Promise.resolve(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(opts.reply ?? ENTRY) } }],
        }),
        { status: 200 },
      ),
    )
  }) as typeof globalThis.fetch
  const providers = Array.from({ length: opts.providers ?? 1 }, (_, i) => ({
    name: `p${String(i)}`,
    baseUrl: 'https://ia.exemplo.test/v1',
    apiKey: 'k',
    model: 'm',
    timeoutMs: 5000,
  }))
  const handler = createAssistantHandler({
    allowedOrigins: [ORIGIN],
    verifyToken: (token) =>
      Promise.resolve(token === 'token-valido' ? claims({ aal: opts.aal ?? 'aal2' }) : null),
    aiAllowed: (token) => {
      gates.push(token)
      return Promise.resolve(opts.gate ?? 'ok')
    },
    llm: createLlmRouter({ providers, fetch, log: () => {} }),
    log: () => {},
  })
  return { handler, bodies, gates }
}

Deno.test('assistant: devolve a leitura validada da frase', async () => {
  const { handler } = setup()
  const res = await handler(
    post({ task: 'entry', text: 'paguei trinta e dois no almoço ontem, inter' }),
  )
  assertEquals(res.status, 200)
  assertEquals(await res.json(), { task: 'entry', result: ENTRY })
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), ORIGIN)
})

Deno.test('assistant: payload mínimo — só a frase mascarada, nada da pessoa', async () => {
  const { handler, bodies } = setup({
    reply: { intent: 'spent_total', period: 'this_month', month: null, categoryHint: null },
  })
  const text = 'quanto gastei? manda pra ana@exemplo.test, conta 12345678'
  const res = await handler(post({ task: 'question', text }))
  assertEquals(res.status, 200)
  const body = bodies[0]
  if (body === undefined) throw new Error('sem chamada')
  const serialized = JSON.stringify(body)
  const messages = body.messages as { role: string; content: string }[]
  assertEquals(messages.length, 2)
  assertEquals(messages[1]?.content, 'quanto gastei? manda pra [oculto], conta [oculto]')
  // Nada do token, do id da pessoa nem do e-mail das claims.
  for (const secret of ['token-valido', claims().sub, 'ana@exemplo.test', '12345678']) {
    assertEquals(serialized.includes(secret), false, `o payload levou ${secret}`)
  }
})

Deno.test('assistant: IA desligada pela pessoa, cota do dia e sem provedor', async () => {
  const off = setup({ gate: 'off' })
  const resOff = await off.handler(post({ task: 'entry', text: 'x 1' }))
  assertEquals([resOff.status, await errorCode(resOff)], [403, 'ai_off'])
  assertEquals(off.bodies.length, 0)

  const limited = setup({ gate: 'rate_limited' })
  const resLimited = await limited.handler(post({ task: 'entry', text: 'x 1' }))
  assertEquals([resLimited.status, await errorCode(resLimited)], [429, 'rate_limited'])

  const none = setup({ providers: 0 })
  const resNone = await none.handler(post({ task: 'entry', text: 'x 1' }))
  assertEquals([resNone.status, await errorCode(resNone)], [503, 'ai_unavailable'])
  assertEquals(none.gates.length, 0)
})

Deno.test('assistant: resposta fora do formato vira ai_unavailable', async () => {
  const { handler } = setup({ reply: { ...ENTRY, accountId: 'injetado' } })
  const res = await handler(post({ task: 'entry', text: 'x 1' }))
  assertEquals([res.status, await errorCode(res)], [503, 'ai_unavailable'])
})

Deno.test('assistant: exige sessão com 2FA e corpo válido', async () => {
  const { handler, bodies } = setup()
  assertEquals(
    await errorCode(await handler(post({ task: 'entry', text: 'x' }, null))),
    'unauthorized',
  )
  assertEquals(
    await errorCode(await handler(post({ task: 'entry', text: 'x' }, 'outro'))),
    'unauthorized',
  )
  assertEquals(
    await errorCode(await setup({ aal: 'aal1' }).handler(post({ task: 'entry', text: 'x' }))),
    'mfa_required',
  )
  for (const body of [
    { task: 'delete', text: 'x' },
    { task: 'entry', text: '' },
    { task: 'entry', text: 'x'.repeat(301) },
    { task: 'entry', text: 'x', extra: 1 },
  ]) {
    assertEquals(await errorCode(await handler(post(body))), 'invalid_input')
  }
  assertEquals(bodies.length, 0)
})

Deno.test('assistant: só POST; OPTIONS responde o CORS', async () => {
  const { handler } = setup()
  const get = await handler(
    new Request('http://localhost/fn', { method: 'GET', headers: { Origin: ORIGIN } }),
  )
  assertEquals(get.status, 405)
  const options = await handler(
    new Request('http://localhost/fn', { method: 'OPTIONS', headers: { Origin: ORIGIN } }),
  )
  assertEquals(options.status, 204)
})
