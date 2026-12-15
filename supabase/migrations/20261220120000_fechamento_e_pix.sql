-- =============================================================================
-- Fatia 16: fechamento do mês em 5 minutos e cobrar com Pix (ADR 0028).
--
-- - A chave Pix da própria pessoa no perfil, para o "Cobrar" montar o Pix
--   copia-e-cola no aparelho. O bot, as Edge Functions e o retrato dos vigias
--   não leem essas colunas.
-- - Metas ("para onde vai a sobra"): uma decisão por mês. O app só anota; a
--   transferência a pessoa faz no banco.
-- - Tetos ajustados num toque, numa transação só.
-- - Foco do mês: a primeira regra própria (alert_rules.kind = 'custom') que os
--   vigias avaliam, uma por mês.
--
-- Ordem de publicação: as Edge Functions sobem ANTES desta migration. O
-- retrato dos vigias passa a ter "customRules", e a função antiga recusa campo
-- a mais (schema estrito); a nova aceita o retrato com e sem o campo.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Chave Pix no perfil
-- O core normaliza antes de gravar (CPF e CNPJ sem pontuação, celular +55,
-- e-mail e chave aleatória em minúsculas) e confere o dígito verificador. O
-- banco garante o tamanho, o alfabeto do BR Code e o tudo-ou-nada.
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column pix_key text
    check (pix_key is null or (char_length(pix_key) between 1 and 77 and pix_key ~ '^[ -~]+$')),
  add column pix_name text
    check (pix_name is null or (char_length(pix_name) between 1 and 25 and pix_name ~ '^[ -~]+$')),
  add column pix_city text
    check (pix_city is null or (char_length(pix_city) between 1 and 15 and pix_city ~ '^[ -~]+$')),
  add constraint profiles_pix_all_or_nothing
    check ((pix_key is null) = (pix_name is null) and (pix_name is null) = (pix_city is null));

grant update (pix_key, pix_name, pix_city) on public.profiles to authenticated;

-- Trocar a chave fica registrado (só o evento, nunca o valor): quem roubasse a
-- sessão poderia trocar a chave para desviar as cobranças.
create function private.log_pix_key_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.pix_key is distinct from old.pix_key then
    insert into public.security_events (user_id, event)
    values (new.user_id, case when new.pix_key is null then 'pix_key_removed' else 'pix_key_changed' end);
  end if;
  return null;
end;
$$;

revoke execute on function private.log_pix_key_change() from public, anon, authenticated;

create trigger profiles_log_pix_key_change
  after update of pix_key on public.profiles
  for each row execute function private.log_pix_key_change();

-- -----------------------------------------------------------------------------
-- 2. Metas e a sobra de cada mês
-- -----------------------------------------------------------------------------
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  target_cents bigint check (target_cents between 1 and 100000000000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create index goals_user_idx on public.goals (user_id, created_at);

create trigger goals_set_updated_at
  before update on public.goals
  for each row execute function private.set_updated_at();

alter table public.goals enable row level security;

create policy "goals: dono lê"
  on public.goals for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "goals: dono cria"
  on public.goals for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "goals: dono altera"
  on public.goals for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "goals: dono apaga"
  on public.goals for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "goals: exige aal2"
  on public.goals as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

grant select, delete on public.goals to authenticated;
grant insert (name, target_cents) on public.goals to authenticated;
grant update (name, target_cents, archived_at) on public.goals to authenticated;

-- Uma decisão por mês: tocar de novo troca o valor, não soma.
create table public.goal_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id uuid not null,
  month date not null check (extract(day from month) = 1 and month >= date '2000-01-01'),
  amount_cents bigint not null check (amount_cents between 1 and 100000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, month),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade
);

create index goal_allocations_goal_idx on public.goal_allocations (goal_id, user_id);

create trigger goal_allocations_set_updated_at
  before update on public.goal_allocations
  for each row execute function private.set_updated_at();

alter table public.goal_allocations enable row level security;

create policy "goal_allocations: dono lê"
  on public.goal_allocations for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "goal_allocations: dono cria"
  on public.goal_allocations for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "goal_allocations: dono altera"
  on public.goal_allocations for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "goal_allocations: dono apaga"
  on public.goal_allocations for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "goal_allocations: exige aal2"
  on public.goal_allocations as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- Gravar é pela set_month_goal (upsert); apagar é o "Desfazer".
grant select, delete on public.goal_allocations to authenticated;
grant insert (goal_id, month, amount_cents) on public.goal_allocations to authenticated;
grant update (goal_id, amount_cents) on public.goal_allocations to authenticated;

create function public.set_month_goal(p_goal_id uuid, p_month date, p_amount_cents bigint)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_id uuid;
begin
  if p_month is null or extract(day from p_month) <> 1
    or p_amount_cents is null or p_amount_cents not between 1 and 100000000000 then
    raise exception 'goal_invalid' using errcode = 'invalid_parameter_value';
  end if;

  perform 1 from public.goals g
  where g.id = p_goal_id and g.user_id = v_user_id and g.archived_at is null;
  if not found then
    raise exception 'goal_not_found' using errcode = 'no_data_found';
  end if;

  insert into public.goal_allocations (goal_id, month, amount_cents)
  values (p_goal_id, p_month, p_amount_cents)
  on conflict (user_id, month)
    do update set goal_id = excluded.goal_id, amount_cents = excluded.amount_cents
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.set_month_goal(uuid, date, bigint) from public, anon;
grant execute on function public.set_month_goal(uuid, date, bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Tetos ajustados num toque: tudo ou nada, numa transação
-- -----------------------------------------------------------------------------
create function public.set_budgets(p_month date, p_items jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_item jsonb;
  v_count integer := 0;
begin
  perform private.require_aal2();
  if p_items is null or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'budget_invalid' using errcode = 'invalid_parameter_value';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object'
      or jsonb_typeof(v_item -> 'categoryId') <> 'string'
      or jsonb_typeof(v_item -> 'plannedCents') <> 'number' then
      raise exception 'budget_invalid' using errcode = 'invalid_parameter_value';
    end if;
    -- set_budget confere o mês, o valor e se a categoria de gasto é da pessoa.
    perform public.set_budget(
      (v_item ->> 'categoryId')::uuid,
      p_month,
      (v_item ->> 'plannedCents')::bigint
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.set_budgets(date, jsonb) from public, anon;
grant execute on function public.set_budgets(date, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Foco do mês (regra própria)
-- filter = {"type": "focus", "month": "AAAA-MM", "categoryId": uuid, "maxCount": 1..31}
-- O core confere de novo (focusFilterSchema) e pula só a regra fora do formato.
-- -----------------------------------------------------------------------------
alter table public.alert_rules
  add constraint alert_rules_focus_filter check (
    filter ->> 'type' is distinct from 'focus'
    or case
      when kind <> 'custom' then false
      when filter - array['type', 'month', 'categoryId', 'maxCount'] <> '{}'::jsonb then false
      when coalesce(filter ->> 'month', '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then false
      when coalesce(filter ->> 'categoryId', '')
        !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then false
      when coalesce(jsonb_typeof(filter -> 'maxCount'), '') <> 'number' then false
      when (filter ->> 'maxCount') !~ '^\d{1,2}$' then false
      else (filter ->> 'maxCount')::integer between 1 and 31
    end
  );

create unique index alert_rules_focus_month
  on public.alert_rules (user_id, (filter ->> 'month'))
  where kind = 'custom' and filter ->> 'type' = 'focus';

create function public.set_month_focus(p_month date, p_category_id uuid, p_max_count integer)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_filter jsonb;
  v_id uuid;
begin
  if p_month is null or extract(day from p_month) <> 1
    or p_max_count is null or p_max_count not between 1 and 31 then
    raise exception 'focus_invalid' using errcode = 'invalid_parameter_value';
  end if;

  perform 1 from public.categories c
  where c.id = p_category_id and c.user_id = v_user_id and c.kind = 'expense';
  if not found then
    raise exception 'focus_category' using errcode = 'no_data_found';
  end if;

  v_filter := jsonb_build_object(
    'type', 'focus',
    'month', to_char(p_month, 'YYYY-MM'),
    'categoryId', p_category_id,
    'maxCount', p_max_count
  );

  insert into public.alert_rules (cadence, local_time, filter, channel, persona, enabled)
  values ('realtime', time '08:00', v_filter, 'telegram', 'pirarucu', true)
  on conflict (user_id, (filter ->> 'month')) where kind = 'custom' and filter ->> 'type' = 'focus'
    do update set filter = excluded.filter, enabled = true
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.set_month_focus(date, uuid, integer) from public, anon;
grant execute on function public.set_month_focus(date, uuid, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Os vigias leem o foco e gravam o aviso dele
-- -----------------------------------------------------------------------------
create or replace function public.monitor_snapshot(p_user_id uuid, p_from date, p_until date)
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
    ), '[]'::jsonb),
    'wishes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'amountCents', w.amount_cents,
        'remindOn', w.remind_on
      ) order by w.remind_on, w.id)
      from public.wishes w
      where w.user_id = p_user_id
        and w.status = 'waiting'
        and w.remind_on >= p_from
        and w.remind_on < p_until
    ), '[]'::jsonb),
    'cardAccountIds', coalesce((
      select jsonb_agg(a.id order by a.id)
      from public.accounts a
      where a.user_id = p_user_id and a.kind = 'credit_card'
    ), '[]'::jsonb),
    'recurringSeries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'seriesKey', s.series_key,
        'cadence', s.cadence,
        'status', s.status,
        'anchorOn', s.anchor_on,
        'amountCents', s.amount_cents,
        'transactionId', s.transaction_id
      ) order by s.id)
      from public.recurring_series s
      where s.user_id = p_user_id
    ), '[]'::jsonb),
    -- Só os focos dos meses da janela; o core fica com o do mês corrente.
    'customRules', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'filter', r.filter) order by r.id)
      from public.alert_rules r
      where r.user_id = p_user_id
        and r.kind = 'custom'
        and r.enabled
        and r.filter ->> 'type' = 'focus'
        and r.filter ->> 'month' >= to_char(p_from, 'YYYY-MM')
    ), '[]'::jsonb)
  );
$$;

-- Quem entra na rodada: um vigia ligado ou um foco do mês recente ligado. Sem
-- isso, quem desligou todos os vigias e combinou um foco nunca seria avisado.
create or replace function public.monitor_users()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct r.user_id), '[]'::jsonb)
  from public.alert_rules r
  where r.enabled
    and (
      r.kind = 'builtin'
      or (
        r.kind = 'custom'
        and r.filter ->> 'type' = 'focus'
        and r.filter ->> 'month'
          >= to_char((now() at time zone 'America/Belem') - interval '1 month', 'YYYY-MM')
      )
    );
$$;

-- Aviso de regra própria só entra se a regra for um foco da pessoa.
create or replace function public.save_alerts(p_user_id uuid, p_alerts jsonb)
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
  select
    p_user_id,
    r.id,
    coalesce(r.monitor_key, a ->> 'monitorKey'),
    coalesce(r.persona, r.monitor_key, 'pirarucu'),
    a ->> 'dedupeKey',
    a -> 'payload'
  from jsonb_array_elements(p_alerts) a
  join public.alert_rules r
    on r.id = (a ->> 'ruleId')::uuid
   and r.user_id = p_user_id
   and (
     (r.kind = 'builtin' and r.monitor_key = a ->> 'monitorKey')
     or (r.kind = 'custom' and r.filter ->> 'type' = 'focus' and a ->> 'monitorKey' = 'month_focus')
   )
  on conflict (user_id, dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.save_alerts(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_alerts(uuid, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Exportação (versão 10): metas e a sobra de cada mês. A chave Pix já sai
-- no perfil.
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
    'format_version', 10,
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
    'wishes', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at) from public.wishes w), '[]'),
    'recurring_series', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at) from public.recurring_series s), '[]'),
    'goals', coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at) from public.goals g), '[]'),
    'goal_allocations', coalesce((select jsonb_agg(to_jsonb(ga) order by ga.month) from public.goal_allocations ga), '[]'),
    'alert_rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.alert_rules r), '[]'),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from public.alerts a), '[]'),
    'telegram_link', (
      select jsonb_build_object(
        'chat_id', l.chat_id,
        'linked_at', l.linked_at,
        'last_account_id', l.last_account_id,
        'quiet_start', to_char(l.quiet_start, 'HH24:MI'),
        'quiet_end', to_char(l.quiet_end, 'HH24:MI')
      )
      from public.telegram_links l
    ),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;
