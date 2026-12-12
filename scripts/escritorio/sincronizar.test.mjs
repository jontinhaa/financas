import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decidir, sincronizar } from './sincronizar.mjs'

const base = {
  branch: 'main',
  upstream: 'origin/main',
  fetchOk: true,
  ahead: 0,
  behind: 0,
  dirty: false,
}

describe('decidir', () => {
  it('avança quando só o GitHub tem commits novos e o PC está limpo', () => {
    expect(decidir({ ...base, behind: 3 })).toEqual({
      acao: 'avancar',
      mensagem: 'Atualizei main com 3 commits novos do GitHub.',
    })
  })

  it('não mexe quando já está igual', () => {
    expect(decidir(base).acao).toBe('nada')
    expect(decidir({ ...base, ahead: 1 }).mensagem).toContain('1 commit local')
  })

  it('não mexe com alterações não salvas', () => {
    const d = decidir({ ...base, behind: 1, dirty: true })
    expect(d.acao).toBe('nada')
    expect(d.mensagem).toContain('alterações não salvas')
  })

  it('não mexe quando divergiu', () => {
    const d = decidir({ ...base, behind: 2, ahead: 1 })
    expect(d.acao).toBe('nada')
    expect(d.mensagem).toContain('divergiram')
  })

  it('não mexe sem internet, sem upstream ou fora de uma branch', () => {
    expect(decidir({ ...base, behind: 1, fetchOk: false }).acao).toBe('nada')
    expect(decidir({ ...base, upstream: null }).mensagem).toContain('git push -u origin main')
    expect(decidir({ ...base, branch: null }).mensagem).toContain('HEAD solto')
  })
})

describe('sincronizar com um repositório de verdade', () => {
  const pastas = []
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
  })

  function git(cwd, ...args) {
    return execFileSync(
      'git',
      ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.com', ...args],
      {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ).trim()
  }

  function montar() {
    const raiz = mkdtempSync(join(tmpdir(), 'sincronizar-'))
    pastas.push(raiz)
    const remoto = join(raiz, 'remoto.git')
    const pc = join(raiz, 'pc')
    const outro = join(raiz, 'outro')
    git(raiz, 'init', '--quiet', '--bare', '--initial-branch=main', remoto)
    git(raiz, 'clone', '--quiet', remoto, outro)
    writeFileSync(join(outro, 'a.txt'), '1\n')
    git(outro, 'add', '.')
    git(outro, 'commit', '--quiet', '-m', 'primeiro')
    git(outro, 'push', '--quiet', 'origin', 'HEAD:main')
    git(raiz, 'clone', '--quiet', remoto, pc)
    return { pc, outro }
  }

  function novoCommitNoGithub(outro, arquivo, conteudo) {
    writeFileSync(join(outro, arquivo), conteudo)
    git(outro, 'add', '.')
    git(outro, 'commit', '--quiet', '-m', `muda ${arquivo}`)
    git(outro, 'push', '--quiet', 'origin', 'HEAD:main')
  }

  it('traz o commit novo do GitHub', () => {
    const { pc, outro } = montar()
    novoCommitNoGithub(outro, 'pnpm-lock.yaml', 'x\n')
    const mensagem = sincronizar(pc)
    expect(mensagem).toBe(
      'Atualizei main com 1 commit novo do GitHub. As dependências mudaram: rode pnpm install.',
    )
    expect(git(pc, 'rev-parse', 'HEAD')).toBe(git(outro, 'rev-parse', 'HEAD'))
  })

  it('não toca em alterações não salvas', () => {
    const { pc, outro } = montar()
    novoCommitNoGithub(outro, 'b.txt', '2\n')
    writeFileSync(join(pc, 'a.txt'), 'mexido no pc\n')
    const antes = git(pc, 'rev-parse', 'HEAD')
    expect(sincronizar(pc)).toContain('alterações não salvas')
    expect(git(pc, 'rev-parse', 'HEAD')).toBe(antes)
  })

  it('fora de um repositório não diz nada', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'sem-git-'))
    pastas.push(pasta)
    expect(sincronizar(pasta)).toBeNull()
  })
})
