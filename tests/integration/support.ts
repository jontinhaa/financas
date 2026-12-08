/**
 * Apoio aos testes de integração: clientes do Supabase local, leitura do
 * Mailpit, gerador de TOTP (RFC 6238) e criação de uma pessoa pronta com 2FA.
 * Todos os e-mails são fictícios (@exemplo.test).
 */
import { createClient } from '@supabase/supabase-js'

import type { Database } from '../../apps/web/src/lib/database.types.ts'

function required(name: string): string {
  const value = process.env[name]
  if (value === undefined || value === '') {
    throw new Error(`${name} ausente: rode com pnpm test:integration (Supabase local ligado)`)
  }
  return value
}

export const env = {
  url: required('SUPABASE_URL'),
  publishableKey: required('SUPABASE_PUBLISHABLE_KEY'),
  secretKey: required('SUPABASE_SECRET_KEY'),
  mailpitUrl: required('MAILPIT_URL'),
}

export const PASSWORD = 'Teste-Integracao-2026' // gitleaks:allow

/** Cliente com o schema gerado: o mesmo tipo que o app usa. */
export function newClient() {
  return createClient<Database>(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@exemplo.test`
}

/** SQL como superusuário, pela rota do pg-meta do Supabase local (só existe no local). */
export async function sql<T = Record<string, unknown>>(query: string): Promise<T[]> {
  const res = await fetch(`${env.url}/pg/query`, {
    method: 'POST',
    headers: {
      apikey: env.secretKey,
      Authorization: `Bearer ${env.secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query }),
  })
  if (!res.ok) throw new Error(`pg/query falhou: ${res.status}`)
  return (await res.json()) as T[]
}

// ----------------------------------------------------------------------------
// Mailpit
// ----------------------------------------------------------------------------
interface MailpitSearch {
  messages: { ID: string; Subject: string }[]
}

/** Espera até haver `count` e-mails com esse assunto para o endereço; devolve quantos achou. */
export async function waitForEmails(
  email: string,
  subjectIncludes: string,
  count: number,
): Promise<number> {
  let found = 0
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = (await (
      await fetch(`${env.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    ).json()) as MailpitSearch
    found = search.messages.filter((m) => m.Subject.includes(subjectIncludes)).length
    if (found >= count) return found
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return found
}

/** Espera o e-mail chegar e devolve token_hash e type do link /auth/confirm. */
export async function confirmationLink(
  email: string,
  subjectIncludes: string,
): Promise<{ tokenHash: string; type: string }> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = (await (
      await fetch(`${env.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    ).json()) as MailpitSearch
    const message = search.messages.find((m) => m.Subject.includes(subjectIncludes))
    if (message) {
      const full = (await (
        await fetch(`${env.mailpitUrl}/api/v1/message/${message.ID}`)
      ).json()) as {
        HTML: string
      }
      const match = /token_hash=([^&"]+)&(?:amp;)?type=([a-z_]+)/.exec(full.HTML)
      if (!match?.[1] || !match[2]) throw new Error('link de confirmação não encontrado no e-mail')
      return { tokenHash: match[1], type: match[2] }
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`e-mail "${subjectIncludes}" não chegou`)
}

// ----------------------------------------------------------------------------
// TOTP (RFC 6238: HMAC-SHA1, passo de 30 s, 6 dígitos) com Web Crypto
// ----------------------------------------------------------------------------
function base32Decode(input: string): Uint8Array<ArrayBuffer> {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = input.replace(/=+$/, '').toUpperCase()
  const bytes: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of clean) {
    const value = alphabet.indexOf(char)
    if (value < 0) throw new Error('segredo TOTP inválido')
    buffer = (buffer << 5) | value
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }
  return new Uint8Array(bytes)
}

export async function totp(secret: string, timeMs = Date.now()): Promise<string> {
  const counter = Math.floor(timeMs / 1000 / 30)
  const message = new ArrayBuffer(8)
  const view = new DataView(message)
  view.setUint32(0, Math.floor(counter / 2 ** 32))
  view.setUint32(4, counter >>> 0)
  const key = await crypto.subtle.importKey(
    'raw',
    base32Decode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  )
  const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', key, message))
  const offset = (hmac[19] ?? 0) & 0x0f
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    ((hmac[offset + 1] ?? 0) << 16) |
    ((hmac[offset + 2] ?? 0) << 8) |
    (hmac[offset + 3] ?? 0)
  return String(binary % 1_000_000).padStart(6, '0')
}

// ----------------------------------------------------------------------------
// Pessoa pronta: cadastrada, e-mail confirmado, 2FA ativo, sessão aal2
// ----------------------------------------------------------------------------
export type Client = ReturnType<typeof newClient>

export interface ReadyUser {
  client: Client
  email: string
  secret: string
  factorId: string
}

export async function verifyTotp(client: Client, factorId: string, secret: string): Promise<void> {
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code: await totp(secret) })
  if (error) throw new Error(`verificação TOTP falhou: ${error.code ?? error.message}`)
}

export async function createReadyUser(prefix: string): Promise<ReadyUser> {
  const client = newClient()
  const email = uniqueEmail(prefix)
  const signUp = await client.auth.signUp({ email, password: PASSWORD })
  if (signUp.error) throw new Error(`cadastro falhou: ${signUp.error.code ?? signUp.error.message}`)

  const link = await confirmationLink(email, 'Confirme seu e-mail')
  const verified = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: 'email' })
  if (verified.error)
    throw new Error(`confirmação falhou: ${verified.error.code ?? verified.error.message}`)

  const enroll = await client.auth.mfa.enroll({ factorType: 'totp' })
  if (enroll.error) throw new Error(`enroll falhou: ${enroll.error.code ?? enroll.error.message}`)
  await verifyTotp(client, enroll.data.id, enroll.data.totp.secret)

  return { client, email, secret: enroll.data.totp.secret, factorId: enroll.data.id }
}
