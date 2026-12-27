import { assertEquals, errorCode } from '../_shared/testing.ts'
import { type AppReleaseDeps, createAppReleaseHandler } from './handler.ts'

const TOKEN = 'token-de-teste-com-tamanho'
const release = {
  action: 'publish',
  channel: 'teste',
  versionCode: 7,
  version: '0.2.0',
  notes: ['Contas a pagar.'],
  sizeBytes: 1000,
  sha256: 'a'.repeat(64),
  required: false,
}

function setup(overrides: Partial<AppReleaseDeps> = {}) {
  const calls: string[] = []
  const handler = createAppReleaseHandler({
    secret: TOKEN,
    log: (message) => void calls.push(`log:${message}`),
    uploadUrl: (path) => Promise.resolve(`https://exemplo.test/${path}`),
    uploadedSize: () => Promise.resolve(1000),
    publish: (r) => {
      calls.push(`publish:${r.channel}:${String(r.versionCode)}:${String('action' in r)}`)
      return Promise.resolve([3, 2])
    },
    removeFiles: (paths) => {
      calls.push(`remove:${paths.join(',')}`)
      return Promise.resolve()
    },
    ...overrides,
  })
  const send = (body: unknown, token: string | null = TOKEN) =>
    handler(
      new Request('http://localhost/fn', {
        method: 'POST',
        headers: token === null ? {} : { 'x-publish-token': token },
        body: JSON.stringify(body),
      }),
    )
  return { send, calls }
}

Deno.test('sem o token, ou com ele errado, não publica', async () => {
  const { send, calls } = setup()
  assertEquals(await errorCode(await send(release, null)), 'unauthorized')
  assertEquals(await errorCode(await send(release, 'outro-token-qualquer-longo')), 'unauthorized')
  assertEquals(calls, [])
})

Deno.test('sem token configurado, fecha', async () => {
  const { send } = setup({ secret: undefined })
  assertEquals((await send(release)).status, 500)
})

Deno.test('start devolve o endereço do arquivo daquela versão', async () => {
  const { send } = setup()
  const res = await send({ action: 'start', channel: 'oficial', versionCode: 9 })
  assertEquals(await res.json(), { uploadUrl: 'https://exemplo.test/oficial/9.apk' })
})

Deno.test('publica e tira os arquivos que passaram da terceira versão', async () => {
  const { send, calls } = setup()
  assertEquals((await send(release)).status, 200)
  assertEquals(calls, ['publish:teste:7:false', 'remove:teste/3.apk,teste/2.apk'])
})

Deno.test('arquivo que não chegou inteiro não entra na lista', async () => {
  for (const size of [null, 999]) {
    const { send, calls } = setup({ uploadedSize: () => Promise.resolve(size) })
    assertEquals(await errorCode(await send(release)), 'invalid_input')
    assertEquals(calls, [])
  }
})

Deno.test('canal, soma e notas tortas são recusados', async () => {
  const { send, calls } = setup()
  for (const bad of [
    { ...release, channel: '../x' },
    { ...release, sha256: 'A' },
    { ...release, notes: [] },
    { ...release, versionCode: 0 },
  ]) {
    assertEquals(await errorCode(await send(bad)), 'invalid_input')
  }
  assertEquals(calls, [])
})
