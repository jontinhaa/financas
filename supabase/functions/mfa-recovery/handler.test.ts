import { assertEquals, claims, errorCode, ORIGIN, post, USER_ID } from '../_shared/testing.ts'
import { createMfaRecoveryHandler, type MfaRecoveryDeps } from './handler.ts'

function setup(overrides: Partial<MfaRecoveryDeps> = {}) {
  const calls: string[] = []
  const deps: MfaRecoveryDeps = {
    allowedOrigins: [ORIGIN],
    verifyToken: (token) =>
      Promise.resolve(token === 'token-valido' ? claims({ aal: 'aal1' }) : null),
    consumeRecoveryCode: (userId, code) => {
      calls.push(`consume:${userId}:${code}`)
      return Promise.resolve(code === 'ABCD2345EFGH' ? { codeId: 'codigo-1' } : 'invalid')
    },
    releaseRecoveryCode: (userId, codeId) => {
      calls.push(`release:${userId}:${codeId}`)
      return Promise.resolve()
    },
    discardRecoveryCodes: (userId) => {
      calls.push(`discard:${userId}`)
      return Promise.resolve()
    },
    removeTotpFactors: (userId) => {
      calls.push(`remove:${userId}`)
      return Promise.resolve()
    },
    signOutOtherSessions: () => {
      calls.push('signout-others')
      return Promise.resolve()
    },
    ...overrides,
  }
  return { handler: createMfaRecoveryHandler(deps), calls }
}

Deno.test(
  'código válido: queima, remove o TOTP, descarta o lote e derruba as outras sessões',
  async () => {
    const { handler, calls } = setup()
    const res = await handler(post({ code: 'abcd-2345-efgh' }))
    assertEquals(res.status, 200)
    assertEquals(calls, [
      `consume:${USER_ID}:ABCD2345EFGH`,
      `remove:${USER_ID}`,
      `discard:${USER_ID}`,
      'signout-others',
    ])
    assertEquals(res.headers.get('Access-Control-Allow-Origin'), ORIGIN)
  },
)

Deno.test('código errado não remove nada', async () => {
  const { handler, calls } = setup()
  const res = await handler(post({ code: 'ZZZZ-2345-EFGH' }))
  assertEquals(res.status, 400)
  assertEquals(await errorCode(res), 'invalid_code')
  assertEquals(
    calls.some((c) => c.startsWith('remove')),
    false,
  )
})

Deno.test('formato impossível nem chega ao banco', async () => {
  const { handler, calls } = setup()
  const res = await handler(post({ code: '0000-0000-0000' }))
  assertEquals(await errorCode(res), 'invalid_code')
  assertEquals(calls, [])
})

Deno.test('sem token ou com token inválido: 401', async () => {
  const { handler } = setup()
  assertEquals((await handler(post({ code: 'ABCD-2345-EFGH' }, null))).status, 401)
  assertEquals((await handler(post({ code: 'ABCD-2345-EFGH' }, 'forjado'))).status, 401)
})

Deno.test('limite de tentativas vira 429', async () => {
  const { handler } = setup({ consumeRecoveryCode: () => Promise.resolve('rate_limited') })
  const res = await handler(post({ code: 'ABCD-2345-EFGH' }))
  assertEquals(res.status, 429)
})

Deno.test('corpo inválido: 400 sem detalhes', async () => {
  const { handler } = setup()
  const res = await handler(post({ codigo: 'x' }))
  assertEquals(await errorCode(res), 'invalid_input')
})

Deno.test('falha ao remover o TOTP: 500 genérico e o código volta a valer', async () => {
  const { handler, calls } = setup({
    removeTotpFactors: () => Promise.reject(new Error('rede caiu')),
  })
  const original = console.error
  console.error = () => {}
  try {
    const res = await handler(post({ code: 'ABCD-2345-EFGH' }))
    assertEquals(res.status, 500)
    assertEquals(await errorCode(res), 'internal')
    assertEquals(calls, [`consume:${USER_ID}:ABCD2345EFGH`, `release:${USER_ID}:codigo-1`])
  } finally {
    console.error = original
  }
})

Deno.test('CORS: origem fora da lista não ganha cabeçalho', async () => {
  const { handler } = setup({ allowedOrigins: ['https://outra.example'] })
  const res = await handler(post({ code: 'ABCD-2345-EFGH' }))
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), null)
})

Deno.test('só aceita POST', async () => {
  const { handler } = setup()
  const res = await handler(new Request('http://localhost/fn', { method: 'GET' }))
  assertEquals(res.status, 405)
})

Deno.test('token do conector do Claude é recusado (ADR 0030)', async () => {
  const { handler, calls } = setup({
    verifyToken: () => Promise.resolve(claims({ aal: 'aal1', client_id: 'cliente-claude' })),
  })
  const res = await handler(post({ code: 'abcd-2345-efgh' }))
  assertEquals(await errorCode(res), 'unauthorized')
  assertEquals(calls, [])
})
