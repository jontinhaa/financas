/**
 * Onde o MCP guarda a configuração e a sessão, fora do repositório:
 * - Windows: %LOCALAPPDATA%\financas-mcp (a pasta Local, não a Roaming: não
 *   vai junto com perfil móvel nem com a sincronia de pastas do Windows)
 * - Linux/macOS: $XDG_CONFIG_HOME/financas-mcp (ou ~/.config/financas-mcp)
 * - FINANCAS_MCP_DIR troca a pasta (testes).
 *
 * config.json: endereço do projeto, chave publishable (pública) e quando
 * entrou. sessao.json: a sessão do Supabase (refresh token). Senha e segredo
 * do 2FA nunca são gravados.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function configDir(env = process.env, platform = process.platform) {
  if (env.FINANCAS_MCP_DIR) return env.FINANCAS_MCP_DIR
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || env.APPDATA
    if (base) return join(base, 'financas-mcp')
  }
  const base = env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(base, 'financas-mcp')
}

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  // No Windows o modo é ignorado; a pasta fica dentro do perfil da pessoa.
  try {
    chmodSync(dir, 0o700)
  } catch {
    // sistema de arquivos sem permissões POSIX
  }
}

/** Grava inteiro ou nada (arquivo temporário + rename), só para o dono. */
function writePrivate(path, text) {
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, text, { mode: 0o600 })
  renameSync(temp, path)
}

function readJson(path) {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

export function readConfig(dir) {
  const value = readJson(join(dir, 'config.json'))
  if (value === null) return null
  const { url, publishableKey, loggedInAt } = value
  if (typeof url !== 'string' || typeof publishableKey !== 'string') return null
  return { url, publishableKey, loggedInAt: typeof loggedInAt === 'string' ? loggedInAt : null }
}

export function writeConfig(dir, config) {
  ensureDir(dir)
  writePrivate(join(dir, 'config.json'), `${JSON.stringify(config, null, 2)}\n`)
}

/** Armazém da sessão para o supabase-js. Lê do disco a cada uso (outro processo pode ter renovado). */
export function fileStorage(dir) {
  const path = join(dir, 'sessao.json')
  const read = () => readJson(path) ?? {}
  return {
    getItem: (key) => {
      const value = read()[key]
      return typeof value === 'string' ? value : null
    },
    setItem: (key, value) => {
      ensureDir(dir)
      writePrivate(path, JSON.stringify({ ...read(), [key]: value }))
    },
    removeItem: (key) => {
      if (!existsSync(path)) return
      const rest = Object.fromEntries(Object.entries(read()).filter(([k]) => k !== key))
      writePrivate(path, JSON.stringify(rest))
    },
  }
}

export function forgetSession(dir) {
  rmSync(join(dir, 'sessao.json'), { force: true })
  const config = readConfig(dir)
  if (config !== null) writeConfig(dir, { ...config, loggedInAt: null })
}
