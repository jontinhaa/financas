import { AI_TASK_DEFINITIONS } from '../../../../packages/core/src/assistant/aiTasks.ts'
import type { AiQuestion } from '../../../../packages/core/src/assistant/question.ts'
import { assertEquals } from '../testing.ts'
import { isAllowedBaseUrl, parseLlmChain, type ProviderConfig } from './config.ts'
import { MAX_TOKENS, retryAfterMs } from './openaiCompatible.ts'
import {
  CONFIG_COOLDOWN_MS,
  createLlmRouter,
  FAILURES_TO_OPEN,
  UNAVAILABLE_COOLDOWN_MS,
} from './router.ts'

const task = AI_TASK_DEFINITIONS.question
const GOOD: AiQuestion = {
  intent: 'spent_total',
  period: 'this_month',
  month: null,
  categoryHint: null,
}

function provider(name: string): ProviderConfig {
  return {
    name,
    baseUrl: `https://${name}.exemplo.test/v1`,
    apiKey: `chave-${name}`,
    model: `modelo-${name}`,
    timeoutMs: 5000,
  }
}

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | 'throw'

const completion = (content: unknown) => ({
  choices: [
    { message: { content: typeof content === 'string' ? content : JSON.stringify(content) } },
  ],
})

/** fetch falso: responde por host, guarda cada chamada (url, cabeçalhos e corpo). */
function fakeFetch(replies: Record<string, Reply[]>) {
  const calls: {
    host: string
    headers: Headers
    body: Record<string, unknown>
    redirect: RequestRedirect | undefined
  }[] = []
  const fn = (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    const host = url.hostname.split('.')[0] ?? ''
    calls.push({
      host,
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      redirect: init?.redirect,
    })
    const reply = replies[host]?.shift() ?? { status: 200, body: completion(GOOD) }
    if (reply === 'throw') return Promise.reject(new TypeError('rede caiu'))
    return Promise.resolve(
      new Response(JSON.stringify(reply.body ?? {}), {
        status: reply.status,
        headers: reply.headers ?? {},
      }),
    )
  }
  return { fetch: fn as typeof fetch, calls }
}

function setup(replies: Record<string, Reply[]>, names = ['groq', 'bedrock']) {
  let clock = 1_000_000
  const logs: string[] = []
  const fake = fakeFetch(replies)
  const router = createLlmRouter({
    providers: names.map(provider),
    fetch: fake.fetch,
    now: () => clock,
    log: (m) => logs.push(m),
  })
  return { router, calls: fake.calls, logs, advance: (ms: number) => (clock += ms) }
}

Deno.test('llm: o primeiro que responde no formato certo vence', async () => {
  const { router, calls } = setup({})
  const result = await router.run(task, 'quanto gastei?', 12000)
  assertEquals(result, { ok: true, value: GOOD, provider: 'groq' })
  assertEquals(calls.length, 1)
})

Deno.test('llm: payload mínimo — só modelo, mensagens, formato, temperatura e limite', async () => {
  const { router, calls } = setup({})
  await router.run(
    task,
    'quanto gastei com mercado? me manda em ana@mail.com, cpf 123.456.789-09',
    12000,
  )
  const call = calls[0]
  if (call === undefined) throw new Error('sem chamada')
  assertEquals(call.redirect, 'error', 'redirecionamento não leva a frase para outro host')
  assertEquals(Object.keys(call.body).sort(), [
    'max_tokens',
    'messages',
    'model',
    'response_format',
    'temperature',
  ])
  assertEquals(call.body.model, 'modelo-groq')
  assertEquals(call.body.temperature, 0)
  assertEquals(call.body.max_tokens, MAX_TOKENS)
  const messages = call.body.messages as { role: string; content: string }[]
  assertEquals(
    messages.map((m) => m.role),
    ['system', 'user'],
  )
  assertEquals(messages[0]?.content, task.system)
  assertEquals(
    messages[1]?.content,
    'quanto gastei com mercado? me manda em [oculto], cpf [oculto]',
  )
  assertEquals(call.headers.get('authorization'), 'Bearer chave-groq')
  const format = call.body.response_format as {
    type: string
    json_schema: { strict: boolean; schema: unknown }
  }
  assertEquals(format.type, 'json_schema')
  assertEquals(format.json_schema.strict, true)
  assertEquals(format.json_schema.schema, task.jsonSchema)
})

Deno.test('llm: 429 respeita o retry-after e passa para o próximo', async () => {
  const { router, calls, advance } = setup({
    groq: [{ status: 429, headers: { 'retry-after': '30' } }],
  })
  assertEquals((await router.run(task, 'x', 12000)).ok && calls.map((c) => c.host), [
    'groq',
    'bedrock',
  ])
  // Dentro dos 30 s, o groq nem é tentado.
  advance(29_000)
  await router.run(task, 'x', 12000)
  assertEquals(calls.at(-1)?.host, 'bedrock')
  assertEquals(calls.length, 3)
  // Depois dos 30 s, volta para o groq.
  advance(2_000)
  await router.run(task, 'x', 12000)
  assertEquals(calls.at(-1)?.host, 'groq')
})

Deno.test('llm: falhas seguidas abrem o disjuntor por 2 min', async () => {
  const fails: Reply[] = Array.from({ length: FAILURES_TO_OPEN }, (_, i) =>
    i % 2 === 0 ? { status: 503 } : 'throw',
  )
  const { router, calls, advance } = setup({ groq: fails })
  for (let i = 0; i < FAILURES_TO_OPEN; i++) await router.run(task, 'x', 12000)
  const before = calls.length
  await router.run(task, 'x', 12000)
  assertEquals(
    calls.slice(before).map((c) => c.host),
    ['bedrock'],
  )
  advance(UNAVAILABLE_COOLDOWN_MS + 1)
  await router.run(task, 'x', 12000)
  assertEquals(calls.at(-1)?.host, 'groq')
})

Deno.test('llm: chave errada ou modelo errado pausam por 10 min e o log avisa', async () => {
  const { router, calls, logs, advance } = setup({
    groq: [{ status: 401 }],
    bedrock: [{ status: 404 }],
  })
  assertEquals(await router.run(task, 'x', 12000), { ok: false, reason: 'exhausted' })
  assertEquals(
    logs.some((l) => l.includes('groq auth 401') && l.includes('confira a chave')),
    true,
  )
  assertEquals(
    logs.some((l) => l.includes('bedrock bad_request 404') && l.includes('confira o modelo')),
    true,
  )
  advance(CONFIG_COOLDOWN_MS - 1)
  assertEquals(await router.run(task, 'x', 12000), { ok: false, reason: 'exhausted' })
  assertEquals(calls.length, 2)
  advance(2)
  assertEquals((await router.run(task, 'x', 12000)).ok, true)
})

Deno.test('llm: resposta fora do formato ou sem JSON tenta o próximo', async () => {
  const { router } = setup({
    groq: [{ status: 200, body: completion({ ...GOOD, intent: 'delete_all' }) }],
    bedrock: [{ status: 200, body: completion('```json\n' + JSON.stringify(GOOD) + '\n```') }],
  })
  assertEquals(await router.run(task, 'x', 12000), { ok: true, value: GOOD, provider: 'bedrock' })
  const garbage = setup({
    groq: [{ status: 200, body: completion('não sei') }],
    bedrock: [{ status: 200, body: { choices: [] } }],
  })
  assertEquals(await garbage.router.run(task, 'x', 12000), { ok: false, reason: 'exhausted' })
})

Deno.test('llm: o log nunca leva o texto da pessoa', async () => {
  const { router, logs } = setup({ groq: [{ status: 500 }] })
  await router.run(task, 'texto secreto do almoço', 12000)
  assertEquals(logs.length, 2)
  assertEquals(
    logs.some((l) => l.includes('secreto') || l.includes('almoço')),
    false,
  )
})

Deno.test('llm: sem provedor, desligado; sem prazo, nem tenta', async () => {
  const empty = createLlmRouter({ providers: [], log: () => {} })
  assertEquals(empty.enabled, false)
  assertEquals(await empty.run(task, 'x', 12000), { ok: false, reason: 'disabled' })
  const { router, calls } = setup({})
  assertEquals(await router.run(task, 'x', 500), { ok: false, reason: 'exhausted' })
  assertEquals(calls.length, 0)
})

Deno.test('llm: retry-after em segundos, em data HTTP e com teto', () => {
  assertEquals(retryAfterMs('2', 0), 2000)
  assertEquals(retryAfterMs(null, 0), null)
  assertEquals(retryAfterMs('lixo', 0), null)
  assertEquals(retryAfterMs(new Date(60_000).toUTCString(), 0), 60_000)
  assertEquals(retryAfterMs('99999', 0), 600_000)
})

Deno.test('llm: cadeia lida do ambiente, com presets e provedor próprio', () => {
  const env: Record<string, string> = {
    LLM_CHAIN: 'groq, bedrock,meu,quebrado,ollama',
    LLM_GROQ_API_KEY: 'g',
    LLM_BEDROCK_API_KEY: 'b',
    LLM_BEDROCK_REGION: 'sa-east-1',
    LLM_MEU_BASE_URL: 'https://gateway.exemplo.test/v1/',
    LLM_MEU_API_KEY: 'm',
    LLM_MEU_MODEL: 'auto',
    LLM_QUEBRADO_BASE_URL: 'http://servidor.exemplo.test/v1',
    LLM_QUEBRADO_API_KEY: 'q',
    LLM_QUEBRADO_MODEL: 'x',
  }
  const logs: string[] = []
  const chain = parseLlmChain(
    (n) => env[n],
    (m) => logs.push(m),
  )
  assertEquals(
    chain.map((p) => [p.name, p.baseUrl, p.model]),
    [
      ['groq', 'https://api.groq.com/openai/v1', 'openai/gpt-oss-20b'],
      [
        'bedrock',
        'https://bedrock-runtime.sa-east-1.amazonaws.com/openai/v1',
        'openai.gpt-oss-20b-1:0',
      ],
      ['meu', 'https://gateway.exemplo.test/v1', 'auto'],
    ],
  )
  // O quebrado (http fora da máquina) e o ollama (sem modelo) ficam de fora, sem vazar chave no log.
  assertEquals(logs.length, 2)
  assertEquals(
    logs.some((l) => l.includes('q') && l.includes('=')),
    false,
  )
})

Deno.test('llm: endereço aceito só https ou local, sem usuário nem query', () => {
  assertEquals(isAllowedBaseUrl('https://api.groq.com/openai/v1'), true)
  assertEquals(isAllowedBaseUrl('http://127.0.0.1:11434/v1'), true)
  assertEquals(isAllowedBaseUrl('http://host.docker.internal:54399/v1'), true)
  assertEquals(isAllowedBaseUrl('http://api.groq.com/openai/v1'), false)
  assertEquals(isAllowedBaseUrl('https://user:pass@api.groq.com/v1'), false)
  assertEquals(isAllowedBaseUrl('https://api.groq.com/v1?key=1'), false)
  assertEquals(isAllowedBaseUrl('não é url'), false)
})
