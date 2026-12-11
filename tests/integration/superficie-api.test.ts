/**
 * O que a API pública expõe para quem não está logado, e o hook de cadastro
 * ligado de verdade no Auth.
 */
import { afterAll, describe, expect, it } from 'vitest'

import { env, newClient, PASSWORD, sql, uniqueEmail } from './support.ts'

describe('superfície da API para anônimos', () => {
  it('a raiz do PostgREST não lista tabelas nem funções, fora o keepalive', async () => {
    const res = await fetch(`${env.url}/rest/v1/`, { headers: { apikey: env.publishableKey } })
    const spec = (await res.json()) as { paths?: Record<string, unknown> }
    // O ping anti-pausa é a única função do anônimo (ADR 0020).
    expect(Object.keys(spec.paths ?? {}).sort()).toEqual(['/', '/rpc/keepalive'])
  })

  it('o keepalive responde true para o anônimo', async () => {
    const client = newClient()
    const ok = await client.rpc('keepalive')
    expect(ok.error).toBeNull()
    expect(ok.data).toBe(true)
  })

  it('anon não lê tabela nem chama RPC', async () => {
    const client = newClient()
    const table = await client.from('accounts').select('id')
    expect(table.error?.code).toBe('42501')
    const rpc = await client.rpc('export_my_data')
    expect(rpc.error?.code).toBe('42501')
  })

  it('o GraphQL não está exposto', async () => {
    const res = await fetch(`${env.url}/graphql/v1`, {
      method: 'POST',
      headers: { apikey: env.publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{ __schema { types { name } } }' }),
    })
    const text = await res.text()
    expect(text).not.toContain('accounts')
  })
})

describe('hook de cadastro no Auth', () => {
  afterAll(async () => {
    await sql(`update private.app_settings set signup_mode = 'open'`)
    await sql(
      `delete from private.signup_allowlist where email::text like 'convite-%@exemplo.test'`,
    )
  })

  it('closed recusa qualquer cadastro', async () => {
    await sql(`update private.app_settings set signup_mode = 'closed'`)
    const { error } = await newClient().auth.signUp({
      email: uniqueEmail('fechado'),
      password: PASSWORD,
    })
    expect(error?.status).toBe(403)
    expect(error?.message).toBe('Cadastro fechado nesta instância.')
  })

  it('allowlist aceita só quem está na lista', async () => {
    await sql(`update private.app_settings set signup_mode = 'allowlist'`)
    const invited = uniqueEmail('convite')
    await sql(`insert into private.signup_allowlist (email) values ('${invited}')`)

    const stranger = await newClient().auth.signUp({
      email: uniqueEmail('estranho'),
      password: PASSWORD,
    })
    expect(stranger.error?.status).toBe(403)

    const guest = await newClient().auth.signUp({ email: invited, password: PASSWORD })
    expect(guest.error).toBeNull()
  })
})
