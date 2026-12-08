-- =============================================================================
-- Fatia 6b: vigias automáticos, agenda e personagens (ADR 0009 e 0017).
--
-- O servidor (Edge Function monitors, chamada pelo pg_cron a cada 15 minutos)
-- lê o retrato de cada pessoa, roda os vigias do core e grava os avisos. A
-- pessoa só lê, marca como lido e apaga: aviso nasce só no servidor.
-- =============================================================================

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- -----------------------------------------------------------------------------
-- 1. Personagens dos vigias embutidos (catálogo em packages/core/src/monitors)
-- -----------------------------------------------------------------------------
update public.alert_rules
set persona = case monitor_key
  when 'duplicate_charge' then 'coruja'
  when 'unusual_spend' then 'onca'
  when 'budget_threshold' then 'jabuti'
  when 'trends' then 'arara'
  when 'monthly_close' then 'pirarucu'
end
where kind = 'builtin';

create or replace function private.handle_new_user()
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

  -- Vigias do ADR 0009, cada um com o seu personagem.
  insert into public.alert_rules (user_id, kind, monitor_key, cadence, weekday, day_of_month, local_time, persona)
  values
    (new.id, 'builtin', 'duplicate_charge', 'realtime', null, null, time '08:00', 'coruja'),
    (new.id, 'builtin', 'unusual_spend', 'daily', null, null, time '20:00', 'onca'),
    (new.id, 'builtin', 'budget_threshold', 'realtime', null, null, time '08:00', 'jabuti'),
    (new.id, 'builtin', 'trends', 'biweekly', null, null, time '09:00', 'arara'),
    (new.id, 'builtin', 'monthly_close', 'monthly', null, 1, time '09:00', 'pirarucu');

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Avisos
-- payload: ids, datas e centavos (schema em core/monitors/payload.ts). O texto
-- sai do catálogo na hora de mostrar; a descrição continua só no lançamento.
-- dedupe_key: o mesmo aviso tem sempre a mesma chave, e o banco guarda uma vez.
-- -----------------------------------------------------------------------------
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  rule_id uuid not null,
  monitor_key text not null check (monitor_key ~ '^[a-z_]{3,40}$'),
  persona text not null check (persona ~ '^[a-z_]{2,30}$'),
  dedupe_key text not null check (char_length(dedupe_key) between 3 and 200),
  payload jsonb not null
    check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 4096),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  -- Dispensado pela pessoa: o conteúdo some e a linha fica só como trava, para o
  -- mesmo aviso não voltar na rodada seguinte (a retenção apaga depois).
  dismissed_at timestamptz,
  unique (user_id, dedupe_key),
  -- Desligar não apaga a regra; só uma regra apagada (rotina própria, v2) leva os avisos.
  foreign key (rule_id, user_id) references public.alert_rules (id, user_id) on delete cascade
);

create index alerts_user_created_idx on public.alerts (user_id, created_at desc);
create index alerts_unread_idx on public.alerts (user_id)
  where read_at is null and dismissed_at is null;
create index alerts_rule_idx on public.alerts (rule_id, user_id);

alter table public.alerts enable row level security;

create policy "alerts: dono lê"
  on public.alerts for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "alerts: dono marca como lido ou dispensa"
  on public.alerts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "alerts: exige aal2"
  on public.alerts as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- Sem INSERT: aviso nasce só no servidor (save_alerts). Sem DELETE: apagar a
-- linha soltaria a trava da dedupe_key e o aviso voltaria em 15 minutos; a
-- pessoa dispensa. No UPDATE, só read_at e dismissed_at.
grant select on public.alerts to authenticated;
grant update (read_at, dismissed_at) on public.alerts to authenticated;

-- Dispensar apaga o conteúdo (valores e ids do payload) na hora, marca como lido
-- e não tem volta. Ler de novo um aviso já lido não muda a data.
create function private.alerts_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.dismissed_at is not null then
    new.dismissed_at := old.dismissed_at;
  elsif new.dismissed_at is not null then
    new.dismissed_at := now();
    new.payload := '{}'::jsonb;
  end if;
  if old.read_at is not null then
    new.read_at := old.read_at;
  elsif new.dismissed_at is not null and new.read_at is null then
    new.read_at := new.dismissed_at;
  end if;
  return new;
end;
$$;

create trigger alerts_before_update
  before update on public.alerts
  for each row execute function private.alerts_before_update();

-- -----------------------------------------------------------------------------
-- 3. O que o servidor chama (só service_role)
-- security definer, como as outras funções do servidor (consume_recovery_code):
-- o service_role não tem GRANT nas tabelas. O filtro por p_user_id fica aqui,
-- num lugar só, e o pgTAP confere.
-- -----------------------------------------------------------------------------

-- Quem tem pelo menos um vigia ligado.
create function public.monitor_users()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct r.user_id), '[]'::jsonb)
  from public.alert_rules r
  where r.kind = 'builtin' and r.enabled;
$$;

-- Retrato de uma pessoa para os vigias (core/monitors/snapshot.ts). Lançamentos
-- de [p_from, p_until). Do reembolso, só ids e valor: o nome de quem deve
-- nunca sai daqui (regra 5).
create function public.monitor_snapshot(p_user_id uuid, p_from date, p_until date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'firstActivity', (select min(t.occurred_on) from public.transactions t where t.user_id = p_user_id),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'parentId', c.parent_id) order by c.id)
      from public.categories c
      where c.user_id = p_user_id
    ), '[]'::jsonb),
    'transactions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'accountId', t.account_id,
        'categoryId', t.category_id,
        'amountCents', t.amount_cents,
        'occurredOn', t.occurred_on,
        'transferId', t.transfer_id,
        'installmentGroupId', t.installment_group_id,
        'description', t.description
      ) order by t.occurred_on, t.id)
      from public.transactions t
      where t.user_id = p_user_id and t.occurred_on >= p_from and t.occurred_on < p_until
    ), '[]'::jsonb),
    'budgets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'categoryId', b.category_id,
        'month', to_char(b.month, 'YYYY-MM'),
        'plannedCents', b.planned_cents
      ) order by b.month, b.category_id)
      from public.budgets b
      where b.user_id = p_user_id
    ), '[]'::jsonb),
    'reimbursements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'expenseTransactionId', r.expense_transaction_id,
        'amountCents', r.amount_cents,
        'settledTransactionId', r.settled_transaction_id
      ) order by r.id)
      from public.reimbursements r
      where r.user_id = p_user_id
    ), '[]'::jsonb),
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'monitorKey', r.monitor_key,
        'dayOfMonth', r.day_of_month,
        'localTime', to_char(r.local_time, 'HH24:MI')
      ) order by r.monitor_key)
      from public.alert_rules r
      where r.user_id = p_user_id and r.kind = 'builtin' and r.enabled
    ), '[]'::jsonb)
  );
$$;

-- Grava os avisos de uma rodada e devolve quantos são novos. Aviso de regra
-- que não é da pessoa (ou não é daquele vigia) é descartado em silêncio; a
-- chave repetida também (é o que torna a rodada idempotente).
create function public.save_alerts(p_user_id uuid, p_alerts jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_alerts is null or jsonb_typeof(p_alerts) <> 'array' or jsonb_array_length(p_alerts) > 200 then
    raise exception 'lote de avisos inválido' using errcode = '22023';
  end if;

  insert into public.alerts (user_id, rule_id, monitor_key, persona, dedupe_key, payload)
  select p_user_id, r.id, r.monitor_key, coalesce(r.persona, r.monitor_key), a ->> 'dedupeKey', a -> 'payload'
  from jsonb_array_elements(p_alerts) a
  join public.alert_rules r
    on r.id = (a ->> 'ruleId')::uuid
   and r.user_id = p_user_id
   and r.kind = 'builtin'
   and r.monitor_key = a ->> 'monitorKey'
  on conflict (user_id, dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.monitor_users() from public, anon, authenticated;
revoke execute on function public.monitor_snapshot(uuid, date, date) from public, anon, authenticated;
revoke execute on function public.save_alerts(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.monitor_users() to service_role;
grant execute on function public.monitor_snapshot(uuid, date, date) to service_role;
grant execute on function public.save_alerts(uuid, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Agenda (ADR 0017)
-- A URL da função e o segredo ficam no Vault (monitors_url e monitors_secret),
-- nunca na migration. Sem os dois, a rodada não faz nada.
-- -----------------------------------------------------------------------------
create function private.invoke_monitors()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'monitors_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'monitors_secret';
  if v_url is null or v_secret is null then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-monitors-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

revoke execute on function private.invoke_monitors() from public, anon, authenticated;

select cron.schedule('monitors-tick', '*/15 * * * *', 'select private.invoke_monitors()');
-- Avisos com mais de 180 dias saem (política de privacidade).
select cron.schedule(
  'alerts-retention',
  '17 7 * * *',
  $$delete from public.alerts where created_at < now() - interval '180 days'$$
);

-- -----------------------------------------------------------------------------
-- 5. Exportação dos dados (LGPD): format_version 5, com os avisos.
-- -----------------------------------------------------------------------------
create or replace function public.export_my_data()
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
    'format_version', 5,
    'profile', (select to_jsonb(p) from public.profiles p),
    'consents', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.consents c), '[]'),
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from public.accounts a), '[]'),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.categories c), '[]'),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) order by t.occurred_on, t.created_at) from public.transactions t), '[]'),
    'imports', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at) from public.imports i), '[]'),
    'category_rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.category_rules r), '[]'),
    'tags', coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at) from public.tags g), '[]'),
    'transaction_tags', coalesce((select jsonb_agg(to_jsonb(tt) order by tt.created_at) from public.transaction_tags tt), '[]'),
    'budgets', coalesce((select jsonb_agg(to_jsonb(b) order by b.month) from public.budgets b), '[]'),
    'reimbursements', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.reimbursements r), '[]'),
    'alert_rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.alert_rules r), '[]'),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from public.alerts a), '[]'),
    'telegram_link', (select jsonb_build_object('chat_id', l.chat_id, 'linked_at', l.linked_at) from public.telegram_links l),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;
