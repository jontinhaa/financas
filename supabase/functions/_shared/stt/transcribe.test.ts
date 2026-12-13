import { assertEquals } from '../testing.ts'
import { parseSttConfig, type SttConfig } from './config.ts'
import { createTranscriber, STT_PROMPT } from './transcribe.ts'

const CONFIG: SttConfig = {
  name: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  apiKey: 'chave-de-teste',
  model: 'whisper-large-v3-turbo',
  timeoutMs: 5000,
}

const AUDIO = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3])

type Reply = { status: number; body?: unknown } | 'throw'

function fakeFetch(replies: Reply[]) {
  const calls: {
    url: string
    headers: Headers
    form: FormData
    redirect: RequestRedirect | undefined
  }[] = []
  const fn = (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: new Headers(init?.headers),
      form: init?.body as FormData,
      redirect: init?.redirect,
    })
    const reply = replies.shift() ?? { status: 200, body: { text: 'açaí 40' } }
    if (reply === 'throw') {
      return Promise.reject(
        new TypeError('error sending request for url (https://api.groq.com/openai/v1)'),
      )
    }
    return Promise.resolve(new Response(JSON.stringify(reply.body ?? {}), { status: reply.status }))
  }
  return { fn: fn as typeof fetch, calls }
}

Deno.test('transcreve e devolve o texto, sem logar o que ouviu', async () => {
  const { fn, calls } = fakeFetch([{ status: 200, body: { text: '  Gastei R$ 40,00 no açaí. ' } }])
  const logs: string[] = []
  const stt = createTranscriber({ config: CONFIG, fetch: fn, log: (m) => logs.push(m) })
  const result = await stt.transcribe(AUDIO)
  assertEquals(result, { ok: true, text: 'Gastei R$ 40,00 no açaí.' })
  assertEquals(calls[0]?.url, 'https://api.groq.com/openai/v1/audio/transcriptions')
  assertEquals(calls[0]?.headers.get('authorization'), 'Bearer chave-de-teste')
  assertEquals(calls[0]?.redirect, 'error')
  assertEquals(
    logs.some((l) => l.includes('açaí') || l.includes('chave')),
    false,
  )
})

Deno.test('payload mínimo: só o arquivo e os campos fixos, com o prompt constante', async () => {
  const { fn, calls } = fakeFetch([])
  await createTranscriber({ config: CONFIG, fetch: fn, log: () => {} }).transcribe(AUDIO)
  const form = calls[0]?.form
  if (form === undefined) throw new Error('sem pedido')
  const keys = [...form.keys()].sort()
  assertEquals(keys, ['file', 'language', 'model', 'prompt', 'response_format', 'temperature'])
  assertEquals(form.get('prompt'), STT_PROMPT)
  assertEquals(form.get('language'), 'pt')
  assertEquals(form.get('model'), 'whisper-large-v3-turbo')
  const file = form.get('file') as File
  assertEquals(file.name, 'voz.ogg')
  assertEquals(new Uint8Array(await file.arrayBuffer()).length, AUDIO.length)
})

Deno.test(
  'falha de rede, 429 e 5xx viram "unavailable", sem lançar e sem a mensagem do erro',
  async () => {
    const { fn } = fakeFetch(['throw', { status: 429 }, { status: 503 }, { status: 200, body: {} }])
    const logs: string[] = []
    const stt = createTranscriber({ config: CONFIG, fetch: fn, log: (m) => logs.push(m) })
    for (let i = 0; i < 2; i++) {
      assertEquals(await stt.transcribe(AUDIO), { ok: false, reason: 'unavailable' })
    }
    assertEquals(
      logs.some((l) => l.includes('error sending')),
      false,
    )
  },
)

Deno.test('429 pausa o provedor: o próximo áudio nem chama', async () => {
  const { fn, calls } = fakeFetch([{ status: 429 }])
  let clock = 0
  const stt = createTranscriber({ config: CONFIG, fetch: fn, now: () => clock, log: () => {} })
  await stt.transcribe(AUDIO)
  assertEquals(await stt.transcribe(AUDIO), { ok: false, reason: 'unavailable' })
  assertEquals(calls.length, 1)
  clock = 61_000
  assertEquals((await stt.transcribe(AUDIO)).ok, true)
})

Deno.test('400 de um áudio ruim não pausa o provedor; 404 pausa', async () => {
  const { fn, calls } = fakeFetch([{ status: 400 }, { status: 200, body: { text: 'açaí 40' } }])
  const stt = createTranscriber({ config: CONFIG, fetch: fn, now: () => 0, log: () => {} })
  assertEquals(await stt.transcribe(AUDIO), { ok: false, reason: 'unavailable' })
  assertEquals((await stt.transcribe(AUDIO)).ok, true)
  assertEquals(calls.length, 2)

  const broken = fakeFetch([{ status: 404 }])
  const misconfigured = createTranscriber({
    config: CONFIG,
    fetch: broken.fn,
    now: () => 0,
    log: () => {},
  })
  await misconfigured.transcribe(AUDIO)
  await misconfigured.transcribe(AUDIO)
  assertEquals(broken.calls.length, 1)
})

Deno.test('eco do prompt no silêncio, inteiro ou cortado, vira texto vazio', async () => {
  const { fn } = fakeFetch([
    { status: 200, body: { text: ` ${STT_PROMPT.toUpperCase()} ` } },
    { status: 200, body: { text: 'valores em reais com algarismos: R$ 12,50' } },
    { status: 200, body: { text: 'Gastei R$ 12,50 no mercado.' } },
    { status: 200, body: { text: 'Valores em reais comprei 30 de pão' } },
  ])
  const stt = createTranscriber({ config: CONFIG, fetch: fn, log: () => {} })
  assertEquals(await stt.transcribe(AUDIO), { ok: true, text: '' })
  assertEquals(await stt.transcribe(AUDIO), { ok: true, text: '' })
  // Fala de verdade com o mesmo valor do prompt continua valendo.
  assertEquals(await stt.transcribe(AUDIO), { ok: true, text: 'Gastei R$ 12,50 no mercado.' })
  // A quarta palavra precisa ser inteira: "comprei" não é "com".
  assertEquals(await stt.transcribe(AUDIO), {
    ok: true,
    text: 'Valores em reais comprei 30 de pão',
  })
})

Deno.test('resposta sem texto não vale', async () => {
  const { fn } = fakeFetch([{ status: 200, body: { nada: 1 } }])
  const stt = createTranscriber({ config: CONFIG, fetch: fn, log: () => {} })
  assertEquals(await stt.transcribe(AUDIO), { ok: false, reason: 'unavailable' })
})

Deno.test('sem configuração, desligada', async () => {
  const stt = createTranscriber({ config: null, log: () => {} })
  assertEquals(stt.enabled, false)
  assertEquals(await stt.transcribe(AUDIO), { ok: false, reason: 'disabled' })
})

Deno.test('config: preset groq usa a chave da IA quando não há STT_API_KEY', () => {
  const env = (vars: Record<string, string>) => (name: string) => vars[name]
  const logs: string[] = []
  assertEquals(
    parseSttConfig(env({}), () => {}),
    null,
  )
  assertEquals(
    parseSttConfig(env({ STT_PROVIDER: 'groq', LLM_GROQ_API_KEY: 'k' }), () => {}),
    {
      name: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'k',
      model: 'whisper-large-v3-turbo',
      timeoutMs: 8000,
    },
  )
  assertEquals(
    parseSttConfig(env({ STT_PROVIDER: 'groq' }), (m) => logs.push(m)),
    null,
  )
  assertEquals(
    parseSttConfig(
      env({
        STT_PROVIDER: 'outro',
        STT_BASE_URL: 'http://exemplo.test/v1',
        STT_API_KEY: 'k',
        STT_MODEL: 'm',
      }),
      (m) => logs.push(m),
    ),
    null,
  )
  assertEquals(
    logs.some((l) => l.includes('k')),
    false,
  )
})
