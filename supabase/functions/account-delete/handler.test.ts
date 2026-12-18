import { assertEquals, claims, errorCode, ORIGIN, post, USER_ID } from '../_shared/testing.ts'
import {
  createAccountDeleteHandler,
  RECENT_TOTP_SECONDS,
  type AccountDeleteDeps,
} from './handler.ts'

const NOW = 1_800_000_000

function setup(overrides: Partial<AccountDeleteDeps> = {}, totpAgo: number | null = 60) {
  const deleted: string[] = []
  const amr =
    totpAgo === null
      ? [{ method: 'password', timestamp: NOW - 120 }]
      : [
          { method: 'password', timestamp: NOW - 3600 },
          { method: 'totp', timestamp: NOW - totpAgo },
        ]
  const deps: AccountDeleteDeps = {
    allowedOrigins: [ORIGIN],
    verifyToken: (token) => Promise.resolve(token === 'token-valido' ? claims({ amr }) : null),
    deleteUser: (userId) => {
      deleted.push(userId)
      return Promise.resolve()
    },
    nowSeconds: () => NOW,
    ...overrides,
  }
  return { handler: createAccountDeleteHandler(deps), deleted }
}

Deno.test('com 2FA recente e e-mail certo, apaga a conta', async () => {
  const { handler, deleted } = setup()
  const res = await handler(post({ email: '  ANA@exemplo.test ' }))
  assertEquals(res.status, 200)
  assertEquals(deleted, [USER_ID])
})

Deno.test('e-mail diferente não apaga', async () => {
  const { handler, deleted } = setup()
  const res = await handler(post({ email: 'outra@exemplo.test' }))
  assertEquals(await errorCode(res), 'email_mismatch')
  assertEquals(deleted, [])
})

Deno.test('TOTP antigo pede confirmação de novo', async () => {
  const { handler, deleted } = setup({}, RECENT_TOTP_SECONDS + 1)
  const res = await handler(post({ email: 'ana@exemplo.test' }))
  assertEquals(await errorCode(res), 'reauth_required')
  assertEquals(deleted, [])
})

Deno.test('sessão sem TOTP pede confirmação', async () => {
  const { handler } = setup({}, null)
  const res = await handler(post({ email: 'ana@exemplo.test' }))
  assertEquals(await errorCode(res), 'reauth_required')
})

Deno.test('sessão aal1 é recusada', async () => {
  const { handler, deleted } = setup({
    verifyToken: () => Promise.resolve(claims({ aal: 'aal1' })),
  })
  const res = await handler(post({ email: 'ana@exemplo.test' }))
  assertEquals(await errorCode(res), 'mfa_required')
  assertEquals(deleted, [])
})

Deno.test('sem token: 401', async () => {
  const { handler } = setup()
  assertEquals((await handler(post({ email: 'ana@exemplo.test' }, null))).status, 401)
})

Deno.test('token do conector do Claude é recusado, mesmo aal2 (ADR 0030)', async () => {
  const { handler, deleted } = setup({
    verifyToken: () => Promise.resolve(claims({ client_id: 'cliente-claude' })),
  })
  const res = await handler(post({ email: 'ana@exemplo.test' }))
  assertEquals(await errorCode(res), 'unauthorized')
  assertEquals(deleted, [])
})
