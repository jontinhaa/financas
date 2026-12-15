import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { configDir, fileStorage, forgetSession, readConfig, writeConfig } from './sessao.mjs'

let dir

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'financas-mcp-')), 'config')
})

afterEach(() => {
  rmSync(join(dir, '..'), { recursive: true, force: true })
})

describe('pasta e arquivos do MCP', () => {
  it('escolhe a pasta pelo sistema', () => {
    expect(configDir({ FINANCAS_MCP_DIR: '/x' }, 'linux')).toBe('/x')
    const local = 'C:\\Users\\a\\AppData\\Local'
    const roaming = 'C:\\Users\\a\\AppData\\Roaming'
    // A sessão fica na Local, que não vai junto com a sincronia do perfil.
    expect(configDir({ APPDATA: roaming, LOCALAPPDATA: local }, 'win32')).toBe(
      join(local, 'financas-mcp'),
    )
    expect(configDir({ APPDATA: roaming }, 'win32')).toBe(join(roaming, 'financas-mcp'))
    expect(configDir({ XDG_CONFIG_HOME: '/cfg' }, 'linux')).toBe(join('/cfg', 'financas-mcp'))
  })

  it('grava a config só para o dono e lê de volta', () => {
    writeConfig(dir, {
      url: 'https://exemplo.supabase.co',
      publishableKey: 'sb_publishable_x',
      loggedInAt: null,
    })
    expect(readConfig(dir)).toEqual({
      url: 'https://exemplo.supabase.co',
      publishableKey: 'sb_publishable_x',
      loggedInAt: null,
    })
    if (process.platform !== 'win32') {
      expect(statSync(join(dir, 'config.json')).mode & 0o777).toBe(0o600)
      expect(statSync(dir).mode & 0o777).toBe(0o700)
    }
  })

  it('armazém de sessão: guarda, lê e apaga; esquecer limpa a entrada', () => {
    const storage = fileStorage(dir)
    expect(storage.getItem('k')).toBeNull()
    storage.setItem('k', 'sessão inventada')
    expect(fileStorage(dir).getItem('k')).toBe('sessão inventada')
    storage.removeItem('k')
    expect(storage.getItem('k')).toBeNull()

    writeConfig(dir, {
      url: 'https://exemplo.supabase.co',
      publishableKey: 'sb_publishable_x',
      loggedInAt: '2026-12-01T00:00:00Z',
    })
    storage.setItem('k', 'outra')
    forgetSession(dir)
    expect(storage.getItem('k')).toBeNull()
    expect(readConfig(dir)?.loggedInAt).toBeNull()
  })

  it('arquivo corrompido não derruba: vira vazio', async () => {
    const storage = fileStorage(dir)
    storage.setItem('k', 'v')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, 'sessao.json'), '{quebrado')
    expect(storage.getItem('k')).toBeNull()
    expect(readFileSync(join(dir, 'sessao.json'), 'utf8')).toBe('{quebrado')
  })
})
