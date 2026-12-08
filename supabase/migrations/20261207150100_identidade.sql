-- =============================================================================
-- Identidade: perfil, consentimentos (LGPD), controle de cadastro e códigos de
-- recuperação do 2FA. Regras no ADR 0011 (identidade e acesso).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Perfil
-- Nasce sozinho no cadastro (trigger em ..._alertas_telegram.sql). Sem INSERT nem
-- DELETE pela API: some junto com o usuário (cascade).
-- -----------------------------------------------------------------------------
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 60),
  -- Horário de silêncio dos vigias (ADR 0009), em horas locais de America/Belem.
  quiet_start smallint not null default 22 check (quiet_start between 0 and 23),
  quiet_end smallint not null default 7 check (quiet_end between 0 and 23),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

alter table public.profiles enable row level security;

create policy "profiles: dono lê"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "profiles: dono altera"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "profiles: exige aal2"
  on public.profiles as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2');

grant select on public.profiles to authenticated;
grant update (display_name, quiet_start, quiet_end) on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Consentimentos (LGPD)
-- Registro de eventos, só inclusão: dar e retirar consentimento são linhas
-- novas. O consentimento vigente é a linha mais recente de cada tipo.
-- A data vem do servidor: o cliente só escolhe tipo, versão e se aceitou.
-- -----------------------------------------------------------------------------
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('privacy_policy')),
  policy_version text not null check (policy_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  granted boolean not null,
  created_at timestamptz not null default now()
);

create index consents_user_kind_idx on public.consents (user_id, kind, created_at desc);

alter table public.consents enable row level security;

create policy "consents: dono lê"
  on public.consents for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "consents: dono registra"
  on public.consents for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "consents: exige aal2"
  on public.consents as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

grant select on public.consents to authenticated;
grant insert (kind, policy_version, granted) on public.consents to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Controle de cadastro
-- Três modos: open (qualquer e-mail), allowlist (só os da lista), closed
-- (ninguém). O padrão é allowlist: uma instância nova nasce fechada para
-- estranhos. O hook do Auth "before user created" consulta isto.
-- Alterar: só por SQL (painel do Supabase ou migration da instância), nunca pela API.
-- -----------------------------------------------------------------------------
create table private.app_settings (
  id boolean primary key default true check (id),
  signup_mode text not null default 'allowlist' check (signup_mode in ('open', 'allowlist', 'closed')),
  updated_at timestamptz not null default now()
);

insert into private.app_settings (id) values (true);

create table private.signup_allowlist (
  email extensions.citext primary key check (email::text ~ '^[^@\s]+@[^@\s]+$'),
  added_at timestamptz not null default now()
);

-- Hook do Auth: recebe o usuário que está para ser criado e aceita ou recusa.
-- Resposta {} aceita; {"error": {...}} recusa com a mensagem dada.
create function private.before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mode text;
  v_email text := event -> 'user' ->> 'email';
begin
  select signup_mode into v_mode from private.app_settings where id;

  if v_mode = 'open' then
    return '{}'::jsonb;
  end if;

  if v_mode = 'allowlist' and v_email is not null and exists (
    -- lower() explícito: com search_path vazio, o operador = do citext não é
    -- encontrado e a comparação cairia no texto comum (sensível a maiúsculas).
    select 1 from private.signup_allowlist where lower(email::text) = lower(v_email)
  ) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Cadastro fechado nesta instância.'
    )
  );
end;
$$;

grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function private.before_user_created(jsonb) from authenticated;

-- -----------------------------------------------------------------------------
-- 4. Códigos de recuperação do 2FA
-- O Supabase Auth não tem códigos de recuperação. Aqui eles são guardados só
-- como hash bcrypt (pgcrypto), sem nenhum GRANT para a API: nem o dono lê.
-- Formato: 12 caracteres de um alfabeto de 30 símbolos sem ambíguos (~59 bits),
-- exibidos como XXXX-XXXX-XXXX. O mesmo alfabeto está em @financas/core.
--
-- Ciclo de vida de um lote:
--   1. regenerate_recovery_codes: apaga o lote anterior e cria 10 códigos ainda
--      NÃO confirmados (confirmed_at nulo). Eles não valem nem contam.
--   2. confirm_recovery_codes: a pessoa disse que guardou; o lote passa a valer.
--      Se ela fechar a aba antes, o app vê 0 códigos e gera outro lote.
--   3. consume_recovery_code (servidor): queima um código confirmado.
--   4. discard_recovery_codes (servidor): depois de uma recuperação bem-sucedida,
--      o resto do lote vai embora; quem guardou um provavelmente guardou todos.
--      Se a recuperação falhar no meio, release_recovery_code devolve o código.
-- -----------------------------------------------------------------------------
create table public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  confirmed_at timestamptz,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index mfa_recovery_codes_user_idx on public.mfa_recovery_codes (user_id) where used_at is null;

alter table public.mfa_recovery_codes enable row level security;
-- Sem políticas e sem GRANT: inacessível para anon e authenticated.
-- A política restrictive de aal2 existe para manter o padrão verificado nos testes.
create policy "mfa_recovery_codes: exige aal2"
  on public.mfa_recovery_codes as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2');

-- Gera um código de 12 caracteres do alfabeto sem ambíguos (sem 0/O, 1/I/L, U).
create function private.random_recovery_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea := extensions.gen_random_bytes(12);
  v_code text := '';
begin
  -- Amostragem por rejeição: só bytes < 240 (= 8 * 30) entram, então
  -- byte % 30 fica uniforme, sem viés para os primeiros símbolos.
  for i in 0..11 loop
    loop
      exit when get_byte(v_bytes, i) < 240;
      v_bytes := set_byte(v_bytes, i, get_byte(extensions.gen_random_bytes(1), 0));
    end loop;
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 30) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- Troca todos os códigos da pessoa por 10 novos e devolve os novos em texto,
-- uma única vez. Exige aal2: só quem já passou pelo 2FA gera códigos.
-- Os novos só valem depois de confirm_recovery_codes.
create function public.regenerate_recovery_codes()
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_codes text[] := array[]::text[];
  v_code text;
begin
  -- Uma geração por vez por pessoa: sem a trava, duas chamadas simultâneas
  -- (duplo clique) apagariam só o que já estava commitado e deixariam 20 códigos.
  perform pg_advisory_xact_lock(hashtextextended('recovery_regen:' || v_user_id, 0));

  if not private.rate_limit_hit('recovery_regen:' || v_user_id, 5, interval '1 hour') then
    raise exception 'muitas tentativas, espere um pouco' using errcode = 'PT429';
  end if;

  delete from public.mfa_recovery_codes where user_id = v_user_id;

  for i in 1..10 loop
    v_code := private.random_recovery_code();
    insert into public.mfa_recovery_codes (user_id, code_hash)
    values (v_user_id, extensions.crypt(v_code, extensions.gen_salt('bf', 10)));
    v_codes := v_codes || (substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4));
  end loop;

  perform private.log_security_event('recovery_codes_generated');
  return v_codes;
end;
$$;

grant execute on function public.regenerate_recovery_codes() to authenticated;

-- A pessoa confirmou que guardou o lote recém-gerado: a partir daqui ele vale.
create function public.confirm_recovery_codes()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_count integer;
begin
  update public.mfa_recovery_codes
  set confirmed_at = now()
  where user_id = v_user_id and confirmed_at is null and used_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.confirm_recovery_codes() to authenticated;

-- Códigos que valem agora (confirmados e não usados).
create function public.recovery_codes_remaining()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- No declare, e não no WHERE: assim aal1 recebe erro mesmo sem nenhum código.
  v_user_id uuid := private.require_aal2();
begin
  return (
    select count(*)::integer
    from public.mfa_recovery_codes
    where user_id = v_user_id and confirmed_at is not null and used_at is null
  );
end;
$$;

grant execute on function public.recovery_codes_remaining() to authenticated;

-- Consome um código. Chamada SÓ pelo servidor (Edge Function mfa-recovery, com a
-- chave de serviço), que já conferiu o JWT da pessoa e passa o user_id dele.
-- O código chega normalizado pelo core (12 caracteres, sem hífen, maiúsculo).
-- Devolve o id do código se ele era válido, confirmado e ainda não usado; senão null.
create function public.consume_recovery_code(p_user_id uuid, p_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.rate_limit_hit('recovery_use:' || p_user_id, 5, interval '1 hour') then
    raise exception 'muitas tentativas, espere um pouco' using errcode = 'PT429';
  end if;

  if p_code is null or p_code !~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$' then
    return null;
  end if;

  select id into v_id
  from public.mfa_recovery_codes
  where user_id = p_user_id
    and confirmed_at is not null
    and used_at is null
    and code_hash = extensions.crypt(p_code, code_hash)
  limit 1
  for update;

  if v_id is null then
    perform private.log_security_event_for(p_user_id, 'recovery_code_failed');
    return null;
  end if;

  update public.mfa_recovery_codes set used_at = now() where id = v_id;
  perform private.log_security_event_for(p_user_id, 'recovery_code_used');
  return v_id;
end;
$$;

revoke execute on function public.consume_recovery_code(uuid, text) from public, anon, authenticated;
grant execute on function public.consume_recovery_code(uuid, text) to service_role;

-- A recuperação falhou depois de queimar o código (ex.: o Auth não removeu o
-- fator): o código volta a valer, para a pessoa não perder uma tentativa à toa.
create function public.release_recovery_code(p_user_id uuid, p_code_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.mfa_recovery_codes
  set used_at = null
  where id = p_code_id and user_id = p_user_id;
$$;

revoke execute on function public.release_recovery_code(uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_recovery_code(uuid, uuid) to service_role;

-- A recuperação deu certo: o resto do lote deixa de valer. A pessoa cadastra o
-- 2FA de novo e o app, vendo 0 códigos, pede que ela gere e guarde um lote novo.
create function public.discard_recovery_codes(p_user_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.mfa_recovery_codes where user_id = p_user_id and used_at is null;
$$;

revoke execute on function public.discard_recovery_codes(uuid) from public, anon, authenticated;
grant execute on function public.discard_recovery_codes(uuid) to service_role;
