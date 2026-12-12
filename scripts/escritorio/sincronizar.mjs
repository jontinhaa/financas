// Gancho SessionStart do Claude Code: ao abrir uma sessão, traz do GitHub a
// versão mais nova da branch atual, mas só quando é seguro (avanço rápido, sem
// alterações locais e sem commits locais por enviar). Em qualquer outro caso,
// só avisa e não mexe em nada. Nunca falha a sessão: sai sempre com código 0.
// Desligar numa sessão: ESCRITORIO_SEM_SYNC=1.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const FETCH_TIMEOUT_MS = 20_000
const GIT_TIMEOUT_MS = 10_000

/**
 * Decide o que fazer a partir do estado do repositório. Função pura.
 * @param {{
 *   branch: string | null,
 *   upstream: string | null,
 *   fetchOk: boolean,
 *   ahead: number,
 *   behind: number,
 *   dirty: boolean,
 * }} estado
 * @returns {{ acao: 'nada' | 'avancar', mensagem: string }}
 */
export function decidir(estado) {
  const { branch, upstream, fetchOk, ahead, behind, dirty } = estado
  if (branch === null) {
    return { acao: 'nada', mensagem: 'HEAD solto (fora de uma branch): não atualizei.' }
  }
  if (upstream === null) {
    return {
      acao: 'nada',
      mensagem: `A branch ${branch} não acompanha nenhuma do GitHub: não atualizei. Para ligar: git push -u origin ${branch}.`,
    }
  }
  if (!fetchOk) {
    return {
      acao: 'nada',
      mensagem:
        'Não consegui falar com o GitHub (sem internet ou sem login). Segui com a versão que está no PC. Se for login, rode git fetch uma vez no terminal.',
    }
  }
  const pendentes =
    ahead > 0 ? ` Há ${plural(ahead, 'commit local', 'commits locais')} ainda não enviados.` : ''
  if (behind === 0) {
    return { acao: 'nada', mensagem: `${branch} já está igual ao GitHub.${pendentes}` }
  }
  const novos = plural(behind, 'commit novo', 'commits novos')
  if (ahead > 0) {
    return {
      acao: 'nada',
      mensagem: `${branch} e ${upstream} divergiram: ${novos} no GitHub e ${plural(ahead, 'commit local', 'commits locais')}. Não mexi; resolva com git pull --rebase ou peça ajuda ao Claude.`,
    }
  }
  if (dirty) {
    return {
      acao: 'nada',
      mensagem: `Há ${novos} no GitHub, mas existem alterações não salvas no PC. Não mexi; guarde com commit ou git stash e rode git pull --ff-only.`,
    }
  }
  return { acao: 'avancar', mensagem: `Atualizei ${branch} com ${novos} do GitHub.` }
}

function plural(n, um, varios) {
  return n === 1 ? `1 ${um}` : `${n} ${varios}`
}

function git(cwd, args, timeout = GIT_TIMEOUT_MS) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout,
    stdio: ['ignore', 'pipe', 'ignore'],
    // Nunca parar esperando senha: sem login, o fetch falha e a sessão segue.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  }).trim()
}

function tentar(fn) {
  try {
    return fn()
  } catch {
    return null
  }
}

/** Lê o estado, aplica a decisão e devolve a mensagem final (ou null fora de um repositório). */
export function sincronizar(cwd) {
  if (tentar(() => git(cwd, ['rev-parse', '--is-inside-work-tree'])) !== 'true') return null
  const branch = tentar(() => git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'])) || null
  const upstream =
    branch === null
      ? null
      : tentar(() => git(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])) ||
        null
  const fetchOk =
    upstream !== null &&
    tentar(() => git(cwd, ['fetch', '--quiet', '--prune'], FETCH_TIMEOUT_MS)) !== null
  let ahead = 0
  let behind = 0
  if (fetchOk) {
    const contagem = tentar(() => git(cwd, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']))
    if (contagem !== null) {
      const [a, b] = contagem.split(/\s+/).map(Number)
      ahead = a ?? 0
      behind = b ?? 0
    }
  }
  const dirty =
    (tentar(() => git(cwd, ['status', '--porcelain', '--untracked-files=no'])) ?? '') !== ''

  const decisao = decidir({ branch, upstream, fetchOk, ahead, behind, dirty })
  if (decisao.acao === 'nada') return decisao.mensagem

  const antes = git(cwd, ['rev-parse', 'HEAD'])
  if (tentar(() => git(cwd, ['merge', '--ff-only', '--quiet', '@{u}'])) === null) {
    return 'Tentei atualizar com o GitHub e não deu (avanço rápido recusado). Não mexi em nada.'
  }
  const mudou = (tentar(() => git(cwd, ['diff', '--name-only', antes, 'HEAD'])) ?? '').split('\n')
  const instalar = mudou.includes('pnpm-lock.yaml')
    ? ' As dependências mudaram: rode pnpm install.'
    : ''
  return `${decisao.mensagem}${instalar}`
}

function principal() {
  if (process.env.ESCRITORIO_SEM_SYNC === '1') return
  const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd()
  const mensagem = tentar(() => sincronizar(cwd))
  if (!mensagem) return
  const texto = `Sincronização com o GitHub: ${mensagem}`
  process.stdout.write(
    JSON.stringify({
      systemMessage: texto,
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: texto },
    }),
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal()
}
