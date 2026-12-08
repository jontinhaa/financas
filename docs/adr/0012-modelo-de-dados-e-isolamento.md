# 0012 — Modelo de dados e isolamento entre pessoas

Status: aceito (2026-12-07)

## Contexto
O ADR 0006 pede RLS em toda tabela. Uma única política, porém, é uma única barreira: um erro nela vaza dados. E o Supabase expõe por padrão o schema `public` para os papéis `anon` e `authenticated`.
Cada conta é isolada (vários usuários na mesma instância, cada um só com os próprios dados). Compartilhar dados entre pessoas (casal, família) continua fora do escopo.

## Decisão
- **Toda tabela em `public` tem `user_id`** com `default auth.uid()` e `on delete cascade` para `auth.users`. Excluir a conta apaga tudo.
- **RLS em toda tabela**, com política por operação (`(select auth.uid()) = user_id`, com `with check` no INSERT e no UPDATE) e uma política *restrictive* que exige `aal2` (ADR 0011).
- **FKs compostas `(id, user_id)`.** Um lançamento só aponta para conta e categoria da mesma pessoa. É uma segunda barreira, que vale mesmo com bug na política.
- **Grants explícitos, por coluna, só para `authenticated`.** `auto_expose_new_tables = false` e `alter default privileges` revogam tudo de `anon` e `authenticated`; cada migration diz o que pode ser lido e gravado. Colunas como `user_id`, `kind` das regras embutidas e `code_hash` não são graváveis pela API.
- **`EXECUTE` revogado de `PUBLIC` por padrão.** Cada função recebe grant explícito. Funções `security definer` usam `set search_path = ''` e nomes qualificados.
- **Schema `private`** para o que a API não deve ver: rate limit, configuração do cadastro, lista de convidados e funções auxiliares.
- **Só `public` na API** (`api.schemas`): sem GraphQL e sem introspecção.
- **Tabelas só de inclusão** para o que é prova: `consents` (LGPD) e `security_events`.
- **Exclusão sem resto:** `private.rate_limits` guarda chaves com o `user_id` e não tem FK; um trigger em `auth.users` limpa essas linhas quando a conta é excluída.
- **Dinheiro em `bigint` de centavos** e datas de lançamento em `date` local de Belém (ADR 0005), com `check` de faixa no banco.
- **Tipos TypeScript gerados do schema** (`pnpm db:types`); o CI falha se o arquivo estiver desatualizado.
- **Testes no banco com pgTAP** (`supabase/tests/database`): um teste varre o catálogo e falha se alguma tabela de `public` não tiver RLS ou a política `aal2`. Outros provam o isolamento entre duas pessoas, as FKs compostas, os grants e o hook de cadastro.

## Alternativas consideradas
- **Só RLS, sem FK composta:** menos colunas nas chaves, mas uma política errada deixaria ligar dados de pessoas diferentes.
- **Um schema por pessoa:** isolamento forte, mas migrations e API ficam muito mais complexas, sem ganho real para poucas contas.
- **Grants amplos e só RLS (padrão do Supabase):** mais simples, mas expõe nomes de tabelas e colunas ao `anon` e deixa gravar colunas que não deveriam mudar.

## Consequências
- Toda migration que cria tabela precisa trazer RLS, as políticas, o grant por coluna e o índice por `user_id`. O teste de estrutura cobra isso no CI.
- Colunas novas não ficam graváveis sozinhas: é preciso lembrar do grant. É de propósito.
- As FKs compostas pedem `unique (id, user_id)` em cada tabela referenciada.
