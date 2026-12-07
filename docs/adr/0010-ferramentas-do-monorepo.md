# 0010 — Ferramentas do monorepo

Status: aceito (2026-12-07)

## Contexto
A fatia 1 precisa de lint, checagem de tipos, testes, build, Supabase local e varredura de segredos, rodando igual na máquina e no CI. Dev solo no Windows, CI no GitHub Actions (Linux).

## Decisão
- **pnpm 12** via Corepack, versão fixada no campo `packageManager`. Workspaces: `apps/*` e `packages/*`.
- **Node 24**, fixado em `.node-version` (usado também pelo CI).
- **TypeScript 6.0** em modo estrito (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). O TypeScript 7 (compilador nativo) já saiu, mas o typescript-eslint 8.74 só aceita `<6.1`; subir quando o typescript-eslint suportar.
- O `core` é consumido como código-fonte TS (`exports` aponta para `src/index.ts`), sem etapa de build. Imports relativos usam extensão `.ts`, o que deixa o mesmo código importável pelas Edge Functions em Deno.
- **ESLint 10** com `strictTypeChecked` do typescript-eslint e **Prettier**. No `packages/core`, o lint proíbe `parseFloat`, `Number.parseFloat` e `toFixed` (regra 1: dinheiro em centavos).
- **Vitest 5** na raiz, rodando com `TZ=UTC` para pegar qualquer dependência escondida do fuso da máquina.
- **Supabase CLI** como devDependency (`pnpm supabase ...`), na pilha local estável. A pilha experimental ("new local stack") foi recusada: experimental não combina com projeto cofre.
- **Gitleaks** pela imagem oficial `ghcr.io/gitleaks/gitleaks`, fixada por digest sha256, com o mesmo comando local e no CI. Sem a action, que pede licença em contas de organização.
- **CI:** actions fixadas por SHA de commit, `permissions: contents: read`, `persist-credentials: false`, `pnpm install --frozen-lockfile`.
- Versões exatas (`--save-exact`) em todas as dependências.

## Consequências
- Atualizar uma action exige trocar o SHA à mão. É o preço de não confiar em tag móvel.
- Lint com checagem de tipos é mais lento, mas pega promessa sem `await` e `any` escondido. Isso vale mais num projeto cofre.
