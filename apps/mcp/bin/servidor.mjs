#!/usr/bin/env node
/**
 * Servidor MCP local (stdio). O Claude Code o inicia sozinho depois do
 * `claude mcp add`. O stdout é só do protocolo; avisos vão para o stderr.
 *
 * Sobe mesmo sem login: aí as ferramentas respondem pedindo `pnpm mcp:entrar`.
 */
import { createInterface } from 'node:readline'

import {
  createFinancasClient,
  handleMessage,
  openStore,
  parseErrorResponse,
  sessionDays,
  sessionExpired,
  StoreError,
  TOOLS,
} from '../src/index.ts'
import { configDir, fileStorage, forgetSession, readConfig } from './sessao.mjs'

// Qualquer console.log de dependência iria corromper o protocolo.
console.log = console.error
console.info = console.error
console.debug = console.error

const dir = configDir()
const days = sessionDays(process.env.FINANCAS_MCP_DIAS)
let client = null
let clientKey = ''

async function getStore() {
  const config = readConfig(dir)
  if (config === null || config.loggedInAt === null) throw new StoreError('signed_out')
  const key = `${config.url}|${config.publishableKey}`
  if (client === null || clientKey !== key) {
    client = createFinancasClient(config.url, config.publishableKey, fileStorage(dir))
    clientKey = key
  }
  if (sessionExpired(config.loggedInAt, new Date(), days)) {
    // Venceu: revoga no Supabase (se der) e apaga a sessão do disco.
    try {
      await client.auth.signOut({ scope: 'local' })
    } catch {
      // sem rede: a sessão some do disco mesmo assim
    }
    forgetSession(dir)
    throw new StoreError('signed_out')
  }
  return openStore(client)
}

const options = {
  tools: TOOLS,
  context: { getStore, now: () => new Date(), deletePreviews: new Map() },
  log: (message) => process.stderr.write(`[financas-mcp] ${message}\n`),
}

const write = (response) => {
  if (response !== null) process.stdout.write(`${JSON.stringify(response)}\n`)
}

// Uma mensagem por vez, na ordem: evita duas gravações correndo juntas.
let queue = Promise.resolve()
createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  if (line.trim() === '') return
  queue = queue
    .then(async () => {
      let message
      try {
        message = JSON.parse(line)
      } catch {
        write(parseErrorResponse())
        return
      }
      write(await handleMessage(message, options))
    })
    // Um passo que falhar não pode travar a fila: as próximas mensagens seguem.
    .catch((error) =>
      options.log(`erro no laço: ${error instanceof Error ? error.name : 'desconhecido'}`),
    )
})

options.log('pronto')
