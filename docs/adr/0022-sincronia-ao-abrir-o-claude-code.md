# 0022 — Sincronia com o GitHub ao abrir o Claude Code

Status: aceito (2026-12-12).

## Contexto
O código muda em mais de um lugar: no PC e em sessões do Claude na nuvem, que abrem PRs direto no GitHub. Ao voltar para o PC, é fácil começar a trabalhar numa versão velha e depois brigar com conflitos.

## Decisão
- Um gancho `SessionStart` do Claude Code, versionado em `.claude/settings.json`, roda `scripts/escritorio/sincronizar.mjs` ao abrir ou retomar uma sessão.
- O script faz `git fetch` e só avança a branch atual por avanço rápido (`git merge --ff-only @{u}`) quando é seguro: há commits novos no GitHub, nenhum commit local por enviar e nenhuma alteração não salva em arquivo versionado.
- Em qualquer outro caso (sem internet, sem login, branch sem upstream, HEAD solto, alterações locais, branches divergentes) ele só avisa e não mexe em nada.
- Nunca pede senha (`GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`), tem tempo-limite e sai sempre com código 0, então nunca trava nem derruba a sessão.
- O aviso aparece para a pessoa (`systemMessage`) e vai para o contexto do Claude (`additionalContext`). Se o `pnpm-lock.yaml` mudou, o aviso pede `pnpm install`.
- Node em vez de shell: o mesmo arquivo roda no Windows, no macOS e no Linux.
- `ESCRITORIO_SEM_SYNC=1` desliga numa sessão.

## Consequências
- Quem clona o repositório ganha o mesmo comportamento. Como só faz avanço rápido, não apaga trabalho de ninguém.
- O gancho não faz `git clone`: na primeira vez, a pessoa clona à mão (README e `docs/instancia-propria.md`).
- Testes em `scripts/escritorio/sincronizar.test.mjs`, com a decisão isolada numa função pura e dois casos com repositórios git de verdade em pasta temporária.
