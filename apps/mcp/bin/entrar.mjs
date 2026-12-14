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

async function signOut(dir) {
  const config = readConfig(dir)
  if (config !== null) {
    try {
      const client = createFinancasClient(config.url, config.publishableKey, fileStorage(dir))
      await client.auth.signOut({ scope: 'local' })
    } catch {
      // sem rede: apaga do disco mesmo assim
    }
  }
  forgetSession(dir)
  console.log('Saí. A sessão do MCP foi apagada deste PC.')
}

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

  // Começa limpo: uma sessão antiga não pode sobrar se o login falhar.
  forgetSession(dir)
  writeConfig(dir, { url, publishableKey, loggedInAt: null })
  const client = createFinancasClient(url, publishableKey, fileStorage(dir))
  const result = await login(client, {
    email: () => ask('E-mail: '),
    password: () => ask('Senha (não aparece): ', { hidden: true }),
    code: () => ask('Código de 6 dígitos do autenticador: '),
    say: (message) => console.log(message),
  })
  if (!result.ok) {
    forgetSession(dir)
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
