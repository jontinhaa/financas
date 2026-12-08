/**
 * Exclusão de conta (Edge Function account-delete): confirmação forte e
 * apagamento em cascata.
 */
import { describe, expect, it } from 'vitest'

import { createReadyUser, env, newClient, PASSWORD, sql } from './support.ts'

async function callDelete(
  accessToken: string,
  email: string,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${env.url}/functions/v1/account-delete`, {
    method: 'POST',
    headers: {
      apikey: env.publishableKey,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email }),
  })
  return { status: res.status, body: await res.json() }
}

describe('exclusão de conta', () => {
  it('pede o e-mail certo e apaga tudo', async () => {
    const user = await createReadyUser('exclui')
    const session = await user.client.auth.getSession()
    const token = session.data.session?.access_token ?? ''
    const userId = session.data.session?.user.id ?? ''

    await user.client.from('accounts').insert({ name: 'Conta fictícia', kind: 'cash' })
    // Cartão com parcela e pagamento: o cascade passa pelos triggers da
    // transferência (ADR 0015) e precisa apagar tudo do mesmo jeito.
    const { data: cash } = await user.client
      .from('accounts')
      .select('id')
      .eq('name', 'Conta fictícia')
      .single()
    const { data: card } = await user.client
      .from('accounts')
      .insert({
        name: 'Cartão fictício',
        kind: 'credit_card',
        card_closing_day: 3,
        card_due_day: 10,
      })
      .select('id')
      .single()
    const paid = await user.client.rpc('create_transfer', {
      p_from_account_id: cash?.id ?? '',
      p_to_account_id: card?.id ?? '',
      p_amount_cents: 1000,
      p_occurred_on: '2026-12-08',
      p_description: 'Pagamento fictício',
    })
    expect(paid.error).toBeNull()
    const split = await user.client.rpc('create_installment_purchase', {
      p_account_id: card?.id ?? '',
      p_description: 'Compra fictícia',
      p_parcels: [
        { occurred_on: '2026-12-15', amount_cents: -500 },
        { occurred_on: '2027-01-15', amount_cents: -500 },
      ],
    })
    expect(split.error).toBeNull()

    const wrong = await callDelete(token, 'outra@exemplo.test')
    expect(wrong).toEqual({ status: 400, body: { error: { code: 'email_mismatch' } } })

    const ok = await callDelete(token, user.email.toUpperCase())
    expect(ok).toEqual({ status: 200, body: { ok: true } })

    const rows = await sql<{ total: number }>(
      `select (select count(*) from public.accounts where user_id = '${userId}')
            + (select count(*) from public.categories where user_id = '${userId}')
            + (select count(*) from public.transactions where user_id = '${userId}')
            + (select count(*) from public.profiles where user_id = '${userId}') as total`,
    )
    expect(Number(rows[0]?.total)).toBe(0)

    const login = await newClient().auth.signInWithPassword({
      email: user.email,
      password: PASSWORD,
    })
    expect(login.error?.code).toBe('invalid_credentials')
  })

  it('sessão sem 2FA não apaga', async () => {
    const user = await createReadyUser('exclui-aal1')
    const client = newClient()
    const login = await client.auth.signInWithPassword({ email: user.email, password: PASSWORD })
    const res = await callDelete(login.data.session?.access_token ?? '', user.email)
    expect(res).toEqual({ status: 403, body: { error: { code: 'mfa_required' } } })
  })
})
