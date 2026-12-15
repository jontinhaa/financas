#!/usr/bin/env node
/**
 * Entra no MCP (pnpm mcp:entrar) ou sai (pnpm mcp:sair).
 *
 * Pede o endereço do projeto e a chave publishable só na primeira vez (ou lê
 * FINANCAS_SUPABASE_URL e FINANCAS_SUPABASE_PUBLISHABLE_KEY), depois e-mail,
 * senha (sem aparecer na tela) e o código do autenticador.
 */
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'

import {
  checkPublishableKey,
  checkSupabaseUrl,
  createFinancasClient,
  login,
  LOGIN_MESSAGES,
  sessionDays,
  STORAGE_KEY,
} from '../src/index.ts'
import { configDir, fileStorage, forgetSession, readConfig, writeConfig } from './sessao.mjs'

const KEY_PROBLEMS = {
  secret_key: 'Essa é a chave SECRETA. Use a publishable (começa com sb_publishable_).',
  service_role: 'Essa é a chave service_role, que passa por cima da RLS. Use a publishable.',
  unknown_format: 'Não parece uma chave publishable (sb_publishable_...) nem a anon.',
}

let muted = false
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!muted) process.stdout.write(chunk)
    done()
  },
})
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY === true })

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    process.stdout.write(question)
    muted = hidden
    rl.question('', (answer) => {
      if (hidden) process.stdout.write('\n')
      muted = false
      resolve(answer)
    })
  })
}

async function askUntilValid(question, check) {
  for (;;) {
    const answer = (await ask(question)).trim()
    const problem = check(answer)
    if (problem === null) return answer
    console.log(problem)
  }
}

/**
 * Revoga no Supabase a sessão gravada (se houver) e apaga do disco. Só apagar
 * o arquivo não basta: uma cópia dele continuaria valendo no servidor.
 */
async function revokeSession(dir) {
  const config = readConfig(dir)
  if (config !== null && fileStorage(dir).getItem(STORAGE_KEY) !== null) {
    try {
      const client = createFinancasClient(config.url, config.publishableKey, fileStorage(dir))
      await client.auth.signOut({ scope: 'local' })
    } catch {
      // sem rede: apaga do disco mesmo assim
    }
  }
  forgetSession(dir)
}

async function signOut(dir) {
  await revokeSession(dir)
  console.log('Saí. A sessão do MCP foi encerrada e apagada deste PC.')
}

// Ctrl+C no meio do login: a sessão só de senha não pode sobrar no disco.
let loginInProgress = false
let interrupted = false
async function onInterrupt() {
  if (interrupted) return
  interrupted = true
  if (loginInProgress) {
    process.stdout.write('\n')
    await revokeSession(dir)
    console.log('Login cancelado. Nada ficou salvo.')
  }
  rl.close()
  process.exit(130)
}
rl.on('SIGINT', () => void onInterrupt())
process.on('SIGINT', () => void onInterrupt())

async function signIn(dir) {
  const saved = readConfig(dir)
  const env = process.env
  const url =
    env.FINANCAS_SUPABASE_URL?.trim() ||
    saved?.url ||
    (await askUntilValid('Endereço do projeto (https://....supabase.co): ', (v) =>
      checkSupabaseUrl(v) ? null : 'Endereço inválido: precisa começar com https://',
    ))
  if (!checkSupabaseUrl(url)) throw new Error('Endereço do projeto inválido.')
  const publishableKey =
    env.FINANCAS_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    saved?.publishableKey ||
    (await askUntilValid('Chave publishable do Supabase: ', (v) => {
      const problem = checkPublishableKey(v)
      return problem === null ? null : KEY_PROBLEMS[problem]
    }))
  const keyProblem = checkPublishableKey(publishableKey)
  if (keyProblem !== null) throw new Error(KEY_PROBLEMS[keyProblem])

  // Começa limpo: a sessão antiga é encerrada no servidor (não só apagada do
  // disco), e não pode sobrar se o login novo falhar.
  const hadSession = saved !== null && fileStorage(dir).getItem(STORAGE_KEY) !== null
  await revokeSession(dir)
  if (hadSession) console.log('A sessão anterior deste PC foi encerrada.')
  writeConfig(dir, { url, publishableKey, loggedInAt: null })
  const client = createFinancasClient(url, publishableKey, fileStorage(dir))
  loginInProgress = true
  const result = await login(client, {
    email: () => ask('E-mail: '),
    password: () => ask('Senha (não aparece): ', { hidden: true }),
    code: () => ask('Código de 6 dígitos do autenticador: '),
    say: (message) => console.log(message),
  })
  loginInProgress = false
  if (!result.ok) {
    await revokeSession(dir)
    console.log(LOGIN_MESSAGES[result.reason])
    process.exitCode = 1
    return
  }
  writeConfig(dir, { url, publishableKey, loggedInAt: new Date().toISOString() })
  const days = sessionDays(env.FINANCAS_MCP_DIAS)
  console.log(`Pronto. O MCP está conectado por ${days} dias neste PC (sessão em ${dir}).`)
}

const dir = configDir()
try {
  if (process.argv.includes('--sair')) await signOut(dir)
  else await signIn(dir)
} catch (error) {
  console.log(error instanceof Error ? error.message : 'Algo deu errado.')
  process.exitCode = 1
} finally {
  rl.close()
}
