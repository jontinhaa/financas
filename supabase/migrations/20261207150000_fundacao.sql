-- =============================================================================
-- Fundação do banco: privilégios padrão, schema private, auxiliares e eventos de
-- segurança. Regras no ADR 0012 (modelo de dados e isolamento).
--
-- Princípio: nada é acessível por padrão. Cada tabela e cada função ganha GRANT
-- explícito, só para o papel que precisa, na migration que a cria.
-- =============================================================================

create extension if not exists citext with schema extensions;

-- -----------------------------------------------------------------------------
-- 1. Privilégios padrão
-- O Postgres dá EXECUTE a PUBLIC em toda função nova, e o Supabase dá acesso a
-- anon/authenticated nos objetos novos do schema public. Aqui desligamos os dois:
-- objetos criados pelo postgres nascem fechados.
-- -----------------------------------------------------------------------------
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
-- O EXECUTE de PUBLIC em funções novas só sai com o revoke GLOBAL (sem IN
-- SCHEMA); o revoke por schema não alcança esse padrão do Postgres.
alter default privileges for role postgres
  revoke execute on functions from public;

-- -----------------------------------------------------------------------------
-- 2. Schema private
-- Fica FORA de api.schemas (config.jsonc): o PostgREST não enxerga nada daqui.
-- -----------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

alter default privileges for role postgres in schema private
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema private
  revoke execute on functions from public, anon, authenticated;

-- Funções de private que outras funções chamam no contexto do usuário logado
-- (ex.: log de evento) precisam de USAGE no schema. Sem api.schemas, isso não
-- abre nenhuma rota HTTP; só permite a chamada de dentro do banco.
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- 3. updated_at automático
-- -----------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Rate limit de janela fixa
-- Usado pelas RPCs que geram segredo (código do Telegram, códigos de
-- recuperação) e pela recuperação de 2FA. O Auth tem os próprios limites.
-- -----------------------------------------------------------------------------
create table private.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

-- Devolve true se a chamada cabe no limite (e conta a chamada); false se estourou.
create function private.rate_limit_hit(p_key text, p_max integer, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window_start timestamptz;
  v_hits integer;
begin
  v_window_start := to_timestamp(
    floor(extract(epoch from now()) / extract(epoch from p_window)) * extract(epoch from p_window)
  );

  insert into private.rate_limits as r (key, window_start, hits)
  values (p_key, v_window_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;

  -- Limpeza oportunista das janelas velhas desta chave.
  delete from private.rate_limits
  where key = p_key and window_start < v_window_start;

  return v_hits <= p_max;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Eventos de segurança (só inclusão)
-- A pessoa vê o próprio histórico; ninguém altera nem apaga pela API. A inclusão
-- acontece só por funções security definer, com user_id = auth.uid() fixo, então
-- ninguém registra evento em nome de outra pessoa.
-- -----------------------------------------------------------------------------
create table public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event text not null check (event ~ '^[a-z_]{3,48}$'),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 1024),
  created_at timestamptz not null default now()
);

create index security_events_user_created_idx
  on public.security_events (user_id, created_at desc);

alter table public.security_events enable row level security;

create policy "security_events: dono lê"
  on public.security_events for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "security_events: exige aal2"
  on public.security_events as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2');

grant select on public.security_events to authenticated;

-- Registra um evento para a pessoa logada.
create function private.log_security_event(p_event text, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sem usuário logado' using errcode = '42501';
  end if;
  insert into public.security_events (user_id, event, metadata)
  values (auth.uid(), p_event, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

grant execute on function private.log_security_event(text, jsonb) to authenticated;

-- Versão para o servidor (Edge Functions com a chave de serviço), que informa o
-- usuário explicitamente porque não há auth.uid() nesse contexto.
create function private.log_security_event_for(p_user_id uuid, p_event text, p_metadata jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.security_events (user_id, event, metadata)
  values (p_user_id, p_event, coalesce(p_metadata, '{}'::jsonb));
$$;

-- -----------------------------------------------------------------------------
-- 6. Exigência de aal2
-- Função usada pelas RPCs security definer, que não passam pela RLS.
-- -----------------------------------------------------------------------------
create function private.require_aal2()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or (auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'exige login com 2FA' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

grant execute on function private.require_aal2() to authenticated;
