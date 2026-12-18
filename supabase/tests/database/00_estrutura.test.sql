-- =============================================================================
-- Estrutura de segurança, verificada pelo catálogo do Postgres.
-- Estes testes são genéricos de propósito: uma tabela ou função NOVA que fure o
-- padrão (sem RLS, sem aal2, aberta para anon) quebra o CI sem ninguém lembrar
-- de escrever teste para ela. Regras no ADR 0012.
-- =============================================================================
begin;
select plan(14);

select is(
  (select array_agg(tablename::text order by tablename) from pg_tables
    where schemaname = 'public' and not rowsecurity),
  null,
  'toda tabela de public tem RLS ligada'
);

select is(
  (select array_agg(t.tablename::text order by t.tablename) from pg_tables t
    where t.schemaname = 'public'
      and not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = t.tablename
          and p.permissive = 'RESTRICTIVE'
          and ((p.qual like '%aal2%' and p.qual like '%client_id%') or p.qual like '%mcp_gate%')
          and 'authenticated' = any (p.roles)
      )),
  null,
  'toda tabela de public tem política restrictive exigindo aal2 sem cliente OAuth (ou o portão do MCP)'
);

-- Toda política que exige aal2 também recusa token de cliente OAuth (ADR 0030):
-- se um dia o token do Claude sair aal2, ele não abre a tabela nova. Escreva
-- (select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null.
select is(
  (select array_agg(policyname::text order by policyname) from pg_policies
    where schemaname = 'public' and permissive = 'RESTRICTIVE'
      and (coalesce(qual, '') || coalesce(with_check, '')) like '%aal2%'
      and (coalesce(qual, '') || coalesce(with_check, '')) not like '%client_id%'),
  null,
  'nenhuma política exige aal2 sem recusar o token de cliente OAuth'
);

-- O portão do MCP remoto (ADR 0030) só vale nas tabelas que o conector usa.
-- Uma tabela nova com ele abriria dados para o Claude sem ninguém decidir.
select is(
  (select array_agg(distinct tablename::text order by tablename::text) from pg_policies
    where schemaname = 'public'
      and (qual like '%mcp_gate%' or with_check like '%mcp_gate%')),
  array['accounts', 'budgets', 'categories', 'category_rules', 'reimbursements', 'transactions'],
  'o portão do MCP fica só nas 6 tabelas do conector'
);

select is(
  (select array_agg(t.tablename::text order by t.tablename) from pg_tables t
    where t.schemaname = 'public'
      and not exists (
        select 1 from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = t.tablename and c.column_name = 'user_id'
      )),
  null,
  'toda tabela de public tem user_id'
);

select is(
  (select array_agg(distinct table_name::text) from information_schema.role_table_grants
    where table_schema in ('public', 'private') and grantee in ('anon', 'PUBLIC')),
  null,
  'anon e PUBLIC não têm GRANT em nenhuma tabela'
);

select is(
  (select array_agg(distinct table_name::text) from information_schema.column_privileges
    where table_schema in ('public', 'private') and grantee in ('anon', 'PUBLIC')),
  null,
  'anon e PUBLIC não têm GRANT em nenhuma coluna'
);

select is(
  (select array_agg(p.oid::regprocedure::text) from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and has_function_privilege('anon', p.oid, 'execute')
      -- Única exceção: o ping anti-pausa, que não lê dados (ADR 0020).
      and p.oid <> 'public.keepalive()'::regprocedure),
  null,
  'anon não executa nenhuma função de public nem de private (fora o keepalive)'
);

select is(
  (select array_agg(table_name::text) from information_schema.role_table_grants
    where table_schema = 'private' and grantee = 'authenticated'),
  null,
  'authenticated não tem GRANT em tabela de private'
);

select is(
  (select array_agg(privilege_type::text) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'mfa_recovery_codes'
      and grantee = 'authenticated'),
  null,
  'authenticated não tem nenhum acesso aos códigos de recuperação'
);

select ok(
  not has_function_privilege('authenticated', 'public.consume_recovery_code(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.release_recovery_code(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.discard_recovery_codes(uuid)', 'execute'),
  'só o servidor consome, devolve ou descarta código de recuperação'
);

select ok(
  not has_function_privilege('authenticated', 'private.before_user_created(jsonb)', 'execute'),
  'só o Auth chama o hook de cadastro'
);

select is(
  (select array_agg(p.oid::regprocedure::text) from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prosecdef
      and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')),
  null,
  'toda função security definer fixa o search_path'
);

select is(
  (select array_agg(column_name::text order by column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'telegram_links'
      and grantee = 'authenticated' and privilege_type = 'SELECT'
      and column_name = 'code_hash'),
  null,
  'authenticated não lê o hash do código do Telegram'
);

select * from finish();
rollback;
