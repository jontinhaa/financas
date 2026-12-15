import { assertEquals } from './testing.ts'
import { createTelegramFiles, isAllowedApiBase, VOICE_MAX_BYTES } from './telegramApi.ts'

Deno.test('TELEGRAM_API_BASE aceita a API oficial e um dublê local', () => {
  assertEquals(isAllowedApiBase('https://api.telegram.org'), true)
  assertEquals(isAllowedApiBase('http://127.0.0.1:9'), true)
  assertEquals(isAllowedApiBase('http://localhost:54399'), true)
  assertEquals(isAllowedApiBase('http://[::1]:8080'), true)
})

Deno.test('TELEGRAM_API_BASE recusa qualquer outro endereço, para o token não sair', () => {
  assertEquals(isAllowedApiBase('https://api.telegram.org.evil.com'), false)
  assertEquals(isAllowedApiBase('http://api.telegram.org'), false)
  assertEquals(isAllowedApiBase('https://exemplo.com'), false)
  assertEquals(isAllowedApiBase('http://127.0.0.1.nip.io'), false)
  assertEquals(isAllowedApiBase('http://user:pw@127.0.0.1:9'), false)
  assertEquals(isAllowedApiBase('http://127.0.0.1:9/outro'), false)
  assertEquals(isAllowedApiBase('ftp://127.0.0.1'), false)
  assertEquals(isAllowedApiBase('nada'), false)
})

// ---------------------------------------------------------------------------
// Download do áudio de voz
// ---------------------------------------------------------------------------

const BOT_TOKEN = '123456:SEGREDO-DO-BOT'
const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 9, 9, 9])

type Step = { status: number; body: BodyInit | null } | 'throw'

function filesWith(steps: Step[]) {
  const urls: string[] = []
  const logs: string[] = []
  const fakeFetch = (input: string | URL | Request) => {
    urls.push(String(input))
    const step = steps.shift() ?? { status: 500, body: null }
    if (step === 'throw') {
      // Como o Deno: a mensagem do erro traz a URL, com o token.
      return Promise.reject(new TypeError(`error sending request for url (${String(input)})`))
    }
    return Promise.resolve(new Response(step.body, { status: step.status }))
  }
  const files = createTelegramFiles({
    apiBase: 'https://api.telegram.org',
    token: BOT_TOKEN,
    fetch: fakeFetch as typeof fetch,
    log: (m) => logs.push(m),
  })
  return { files, urls, logs }
}

const getFileOk = (path: string): Step => ({
  status: 200,
  body: JSON.stringify({ ok: true, result: { file_id: 'x', file_path: path } }),
})

Deno.test('baixa o áudio: getFile e depois o arquivo', async () => {
  const { files, urls } = filesWith([getFileOk('voice/file_12.oga'), { status: 200, body: OGG }])
  const bytes = await files.fetchVoice('AwACAgEAAxkBAAI')
  assertEquals(bytes === null ? null : [...bytes], [...OGG])
  assertEquals(urls[1], `https://api.telegram.org/file/bot${BOT_TOKEN}/voice/file_12.oga`)
})

Deno.test('recusa caminho fora de voice/ ou com ".." sem baixar', async () => {
  for (const path of ['documents/a.pdf', 'voice/../x', '../voice/a', 'voice/a?b=1', 'voice/']) {
    const { files, urls } = filesWith([getFileOk(path), { status: 200, body: OGG }])
    assertEquals(await files.fetchVoice('AwACAgEAAxkBAAI'), null)
    assertEquals(urls.length, 1)
  }
})

Deno.test('recusa file_id fora do formato sem chamar nada', async () => {
  const { files, urls } = filesWith([])
  assertEquals(await files.fetchVoice('../getMe'), null)
  assertEquals(urls.length, 0)
})

Deno.test('passou de 1 MB ou não é Ogg: recusa', async () => {
  const big = new Uint8Array(VOICE_MAX_BYTES + 1)
  big.set(OGG)
  const one = filesWith([getFileOk('voice/a.oga'), { status: 200, body: big }])
  assertEquals(await one.files.fetchVoice('abc'), null)
  const two = filesWith([
    getFileOk('voice/a.oga'),
    { status: 200, body: new Uint8Array([1, 2, 3, 4]) },
  ])
  assertEquals(await two.files.fetchVoice('abc'), null)
})

Deno.test(
  'o token nunca aparece no log, nem quando o fetch falha com a URL na mensagem',
  async () => {
    const scenarios: Step[][] = [
      ['throw'],
      [getFileOk('voice/a.oga'), 'throw'],
      [{ status: 401, body: null }],
      [getFileOk('voice/a.oga'), { status: 404, body: null }],
    ]
    for (const steps of scenarios) {
      const { files, logs } = filesWith(steps)
      assertEquals(await files.fetchVoice('abc'), null)
      assertEquals(logs.length > 0, true)
      assertEquals(
        logs.some((l) => l.includes('SEGREDO') || l.includes('/file/') || l.includes('abc')),
        false,
      )
    }
  },
)
