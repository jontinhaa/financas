-- =============================================================================
-- Regras de alerta (ADR 0009), vínculo com o Telegram (ADR 0003), preparação
-- da conta nova e exportação dos dados (LGPD).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Regras de alerta
-- builtin = vigias que já vêm prontos (a pessoa liga, desliga e ajusta horário
-- e canal, mas não cria nem apaga). custom = rotinas próprias (v2).
-- O formato do filtro é validado com Zod no core (alerts/ruleFilter.ts); aqui o
-- banco só garante que é um objeto pequeno.
-- -----------------------------------------------------------------------------
create table public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'custom' check (kind in ('builtin', 'custom')),
  monitor_key text check (monitor_key is null or monitor_key ~ '^[a-z_]{3,40}$'),
  cadence text not null check (cadence in ('realtime', 'daily', 'weekly', 'biweekly', 'monthly')),
  weekday smallint check (weekday between 0 and 6),
  day_of_month smallint check (day_of_month between 1 and 28),
  local_time time not null default time '08:00',
  filter jsonb not null default '{}'::jsonb
    check (jsonb_typeof(filter) = 'object' and pg_column_size(filter) <= 2048),
  channel text not null default 'telegram' check (channel in ('telegram', 'app')),
  -- Personagem que assina o alerta (nomes definidos na fatia 6).
  persona text check (persona is null or persona ~ '^[a-z_]{2,30}$'),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check ((kind = 'builtin') = (monitor_key is not null)),
  check ((cadence = 'weekly') = (weekday is not null)),
  check ((cadence = 'monthly') = (day_of_month is not null))
);

create unique index alert_rules_builtin_key on public.alert_rules (user_id, monitor_key) where kind = 'builtin';

create trigger alert_rules_set_updated_at
  before update on public.alert_rules
  for each row execute function private.set_updated_at();

alter table public.alert_rules enable row level security;

create policy "alert_rules: dono lê"
  on public.alert_rules for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "alert_rules: dono cria rotina própria"
  on public.alert_rules for insert to authenticated
  with check ((select auth.uid()) = user_id and kind = 'custom');

create policy "alert_rules: dono altera"
  on public.alert_rules for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "alert_rules: dono apaga rotina própria"
  on public.alert_rules for delete to authenticated
  using ((select auth.uid()) = user_id and kind = 'custom');

create policy "alert_rules: exige aal2"
  on public.alert_rules as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

grant select, delete on public.alert_rules to authenticated;
grant insert (cadence, weekday, day_of_month, local_time, filter, channel, persona, enabled)
  on public.alert_rules to authenticated;
-- kind e monitor_key não entram no UPDATE: um vigia embutido não vira rotina própria.
grant update (cadence, weekday, day_of_month, local_time, filter, channel, enabled)
  on public.alert_rules to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Vínculo com o Telegram
-- O app gera um código de 6 dígitos (10 min). O bot (fatia 7, com a chave de
-- serviço) confere o hash, grava o chat_id e apaga o código. A pessoa vê se
-- está vinculada e pode desvincular, mas nunca lê o hash.
-- -----------------------------------------------------------------------------
create table public.telegram_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  chat_id bigint unique,
  code_hash text,
  code_expires_at timestamptz,
  linked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((code_hash is null) = (code_expires_at is null))
);

create trigger telegram_links_set_updated_at
  before update on public.telegram_links
  for each row execute function private.set_updated_at();

alter table public.telegram_links enable row level security;

create policy "telegram_links: dono lê"
  on public.telegram_links for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "telegram_links: dono desvincula"
  on public.telegram_links for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "telegram_links: exige aal2"
  on public.telegram_links as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2');

-- Leitura só das colunas sem segredo.
grant select (user_id, chat_id, code_expires_at, linked_at) on public.telegram_links to authenticated;
grant delete on public.telegram_links to authenticated;

-- Gera um código novo e devolve em texto uma única vez. Gerar de novo invalida
-- o anterior. Limite: 5 por hora.
--
-- Requisitos para o CONSUMO do código no bot (fatia 7). 6 dígitos são só 1
-- milhão de combinações, e o hash SHA-256 sem sal não protege se a tabela vazar:
--   - limite de erros por chat_id (ex.: 5 erros bloqueiam o chat por 1 hora);
--   - vínculo atômico: update ... where code_hash = ... and code_expires_at > now(),
--     apagando o código no mesmo comando (uso único);
--   - código igual em duas contas ao mesmo tempo é recusado, nunca escolhido;
--   - alternativa melhor, se couber: deep link t.me/<bot>?start=<token de 128 bits>.
create function public.create_telegram_link_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_code text;
begin
  if not private.rate_limit_hit('telegram_code:' || v_user_id, 5, interval '1 hour') then
    raise exception 'muitas tentativas, espere um pouco' using errcode = 'PT429';
  end if;

  -- 6 dígitos uniformes: 4 bytes aleatórios mod 1.000.000 (viés < 0,03%).
  v_code := lpad(
    ((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint & 4294967295) % 1000000)::text,
    6, '0'
  );

  insert into public.telegram_links (user_id, code_hash, code_expires_at)
  values (v_user_id, encode(extensions.digest(v_code, 'sha256'), 'hex'), now() + interval '10 minutes')
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, code_expires_at = excluded.code_expires_at;

  perform private.log_security_event('telegram_code_created');
  return v_code;
end;
$$;

grant execute on function public.create_telegram_link_code() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Conta nova
-- Ao criar o usuário no Auth: perfil, categorias padrão e vigias embutidos.
-- -----------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id) values (new.id);

  insert into public.categories (user_id, name, kind)
  select new.id, c.name, c.kind
  from (values
    ('Mercado', 'expense'),
    ('Alimentação', 'expense'),
    ('Transporte', 'expense'),
    ('Moradia', 'expense'),
    ('Contas da casa', 'expense'),
    ('Saúde', 'expense'),
    ('Educação', 'expense'),
    ('Lazer', 'expense'),
    ('Assinaturas', 'expense'),
    ('Compras', 'expense'),
    ('Outros gastos', 'expense'),
    ('Salário', 'income'),
    ('Freela', 'income'),
    ('Pix recebido', 'income'),
    ('Outras receitas', 'income')
  ) as c (name, kind);

  -- Vigias do ADR 0009. Personagens entram na fatia 6.
  insert into public.alert_rules (user_id, kind, monitor_key, cadence, weekday, day_of_month, local_time)
  values
    (new.id, 'builtin', 'duplicate_charge', 'realtime', null, null, time '08:00'),
    (new.id, 'builtin', 'unusual_spend', 'daily', null, null, time '20:00'),
    (new.id, 'builtin', 'budget_threshold', 'realtime', null, null, time '08:00'),
    (new.id, 'builtin', 'trends', 'biweekly', null, null, time '09:00'),
    (new.id, 'builtin', 'monthly_close', 'monthly', null, 1, time '09:00');

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Conta excluída: o cascade apaga as tabelas de public. private.rate_limits não
-- tem FK (a chave é texto, '<ação>:<user_id>'), então é limpa aqui.
create function private.handle_deleted_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.rate_limits where key like '%:' || old.id::text;
  return old;
end;
$$;

create trigger on_auth_user_deleted
  after delete on auth.users
  for each row execute function private.handle_deleted_user();

-- -----------------------------------------------------------------------------
-- 4. Exportar meus dados (LGPD, direito de acesso e portabilidade)
-- security invoker: roda com as permissões de quem chama, então a RLS filtra
-- tudo. Não há como esta função devolver dado de outra pessoa.
-- -----------------------------------------------------------------------------
create function public.export_my_data()
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform private.require_aal2();

  select jsonb_build_object(
    'exported_at', now(),
    'format_version', 1,
    'profile', (select to_jsonb(p) from public.profiles p),
    'consents', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.consents c), '[]'),
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from public.accounts a), '[]'),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.categories c), '[]'),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) order by t.occurred_on, t.created_at) from public.transactions t), '[]'),
    'budgets', coalesce((select jsonb_agg(to_jsonb(b) order by b.month) from public.budgets b), '[]'),
    'alert_rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.alert_rules r), '[]'),
    'telegram_link', (select jsonb_build_object('chat_id', l.chat_id, 'linked_at', l.linked_at) from public.telegram_links l),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;

grant execute on function public.export_my_data() to authenticated;
