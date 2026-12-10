/**
 * Função assistant contra o Supabase local (ADR 0019): o portão do servidor
 * (sessão aal2, consentimento e cota) roda de verdade. A cadeia local tem só um
 * provedor falso numa porta que não responde (supabase/config.jsonc), então,
 * com a IA ligada, o melhor resultado possível é "indisponível" e nenhum texto
 * sai da máquina.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import type { LedgerGateway } from '../../apps/web/src/features/ledger/data/ledgerGateway.ts'
import { createSupabaseLedgerGateway } from '../../apps/web/src/features/ledger/data/supabaseLedgerGateway.ts'
import { PRIVACY_POLICY_VERSION } from '../../apps/web/src/features/legal/policy.ts'
import { createReadyUser, env, type ReadyUser } from './support.ts'

const PHRASE = 'paguei trinta e dois no almoço ontem'

describe('IA pela função assistant', () => {
  let ana: ReadyUser
  let gateway: LedgerGateway

  beforeAll(async () => {
    ana = await createReadyUser('ia-a')
    gateway = createSupabaseLedgerGateway(ana.client)
  })

  it('sem sessão, a função recusa antes de olhar o texto', async () => {
    const res = await fetch(`${env.url}/functions/v1/assistant`, {
      method: 'POST',
      headers: { apikey: env.publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'entry', text: PHRASE }),
    })
    await res.body?.cancel()
    expect(res.status).toBe(401)
  })

  it('começa desligada e responde ai_off sem chamar o provedor', async () => {
    expect(await gateway.getAiEnabled()).toEqual({ ok: true, value: false })
    expect(await gateway.interpretWithAi('entry', PHRASE)).toEqual({ ok: false, error: 'ai_off' })
  })

  it('ligada, passa do portão; o provedor local não responde e vira ai_unavailable', async () => {
    expect(await gateway.setAiEnabled(true, PRIVACY_POLICY_VERSION)).toEqual({
      ok: true,
      value: undefined,
    })
    expect(await gateway.getAiEnabled()).toEqual({ ok: true, value: true })
    expect(await gateway.interpretWithAi('question', 'quanto sobrou pra gastar?')).toEqual({
      ok: false,
      error: 'ai_unavailable',
    })
  })

  it('desligar de novo vale na hora', async () => {
    expect((await gateway.setAiEnabled(false, PRIVACY_POLICY_VERSION)).ok).toBe(true)
    expect(await gateway.interpretWithAi('entry', PHRASE)).toEqual({ ok: false, error: 'ai_off' })
  })

  it('a versão do bot não é chamável pelo app', async () => {
    const { data: user } = await ana.client.auth.getUser()
    const { error } = await ana.client.rpc('bot_ai_allowed', { p_user_id: user.user?.id ?? '' })
    expect(error).not.toBeNull()
  })
})
