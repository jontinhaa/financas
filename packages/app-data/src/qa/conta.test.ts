/** QA do APK: conta no app, com o supabase-js de verdade e a rede inventada. */
import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'

import { createSupabaseAuthGateway } from '../auth/data/supabaseAuthGateway.ts'
import type { Database } from '../lib/database.types.ts'

const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '')
const EXP = Math.floor(Date.now() / 1000) + 3600
const TOKEN = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: 'u1', aal: 'aal2', exp: EXP, session_id: 's1' })}.c2ln`

function setup(answer: (path: string) => Response | 'offline') {
  const asked: string[] = []
  const disk = new Map<string, string>()
  disk.set(
    'sessao',
    JSON.stringify({
      access_token: TOKEN,
      refresh_token: 'r1',
      expires_at: EXP,
      expires_in: 3600,
      token_type: 'bearer',
      user: { id: 'u1', email: 'ana@exemplo.test', factors: [] },
    }),
  )
  const supabase = createClient<Database>('https://x.exemplo.test', 'chave-publica-inventada', {
    auth: {
      storageKey: 'sessao',
      autoRefreshToken: false,
      storage: {
        getItem: (k) => disk.get(k) ?? null,
        setItem: (k, v) => void disk.set(k, v),
        removeItem: (k) => void disk.delete(k),
      },
    },
    global: {
      fetch: (input) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        asked.push(url.pathname + url.search)
        const response = answer(url.pathname)
        return response === 'offline'
          ? Promise.reject(new TypeError('Network request failed'))
          : Promise.resolve(response)
      },
    },
  })
  return {
    gateway: createSupabaseAuthGateway(supabase),
    asked,
    disk,
  }
}
const outcome = async (run: () => Promise<unknown>) => {
  try {
    return await run()
  } catch (error) {
    return { ok: false, error }
  }
}

describe('X1 sair de todos os aparelhos', () => {
  it('com rede, pede ao servidor para encerrar todas', async () => {
    const { gateway, asked } = setup(() => new Response(null, { status: 204 }))
    expect(await gateway.signOut('global')).toMatchObject({ ok: true })
    // Primeiro todas, com a confirmação; só depois este aparelho esquece a sessão.
    expect(asked[0]).toBe('/auth/v1/logout?scope=global')
  })
  it.each([
    ['sem internet', () => 'offline' as const],
    ['servidor fora', () => new Response('{}', { status: 503 })],
    // O supabase-js chama isto de "já saiu", mas nada foi encerrado nos outros aparelhos.
    [
      'sessão recusada',
      () => new Response('{"code":"session_not_found","message":"x"}', { status: 403 }),
    ],
  ])('%s: quem chamou fica sabendo que não encerrou', async (_, answer) => {
    const { gateway, disk } = setup(answer)
    expect(await outcome(() => gateway.signOut('global'))).toMatchObject({
      ok: false,
    })
    expect(disk.has('sessao')).toBe(true)
  })
})

describe('sair só deste aparelho', () => {
  it('sem internet, sai do mesmo jeito', async () => {
    const { gateway, disk } = setup(() => 'offline')
    expect(await gateway.signOut('local')).toMatchObject({ ok: true })
    expect(disk.has('sessao')).toBe(false)
  })
})

describe('X2 sem internet, o texto diz que é a internet', () => {
  it.each(['exportData', 'regenerateRecoveryCodes', 'confirmRecoveryCodes'] as const)(
    '%s',
    async (name) => {
      const { gateway } = setup(() => 'offline')
      expect(await gateway[name]()).toEqual({ ok: false, error: 'network' })
    },
  )
})
