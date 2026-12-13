-- =============================================================================
-- Fatia 14: antes de comprar, com o "Cabe no bolso?" e a geladeira de desejos
-- (ADR 0026).
--
-- A simulação não grava nada: o core calcula sobre os lançamentos do cartão.
-- A geladeira guarda o desejo; no dia marcado, a Preguiça (o vigia wish_check,
-- na mesma rodada dos vigias do ADR 0017) pergunta se a pessoa ainda quer.
--
-- Ordem de publicação: as Edge Functions sobem ANTES desta migration. O
-- retrato dos vigias passa a ter "wishes", e a função antiga recusa campo a
-- mais (schema estrito); a nova aceita o retrato com e sem o campo.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Desejos
-- O nome do desejo fica só no banco, no app e no chat da própria pessoa: nunca
-- vai para a IA, para o payload do aviso nem para log.
-- -----------------------------------------------------------------------------
create table public.wishes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  amount_cents bigint not null check (amount_cents between 1 and 100000000000),
  -- Como pretende pagar (opcional): parcelas e conta, para o "Ainda quero"
  -- simular do mesmo jeito.
  installment_count smallint check (installment_count between 1 and 48),
  account_id uuid,
  status text not null default 'waiting'
    check (status in ('waiting', 'still_want', 'gave_up', 'bought')),
  -- Dia de perguntar (Belém). A hora vem da regra do vigia (19h por padrão).
  remind_on date not null default ((now() at time zone 'America/Belem')::date + 7),
  -- Dia da decisão (Belém), preenchido pelo trigger: base do placar do ano.
  decided_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check ((status in ('waiting', 'still_want')) = (decided_on is null)),
  check (remind_on between (created_at at time zone 'America/Belem')::date - 1
                       and (created_at at time zone 'America/Belem')::date + 90),
  foreign key (account_id, user_id)
    references public.accounts (id, user_id) on delete set null (account_id)
);

-- O retrato dos vigias lê os desejos esperando a cada 15 minutos.
create index wishes_due_idx on public.wishes (user_id, remind_on) where status = 'waiting';
create index wishes_user_idx on public.wishes (user_id, created_at);
create index wishes_account_idx on public.wishes (account_id, user_id) where account_id is not null;

create trigger wishes_set_updated_at
  before update on public.wishes
  for each row execute function private.set_updated_at();

-- A data da decisão acompanha o status: sai de "esperando" → hoje em Belém;
-- volta para "esperando" (desfazer no app) → limpa.
create function private.wish_decided_on()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('waiting', 'still_want') then
    new.decided_on := null;
  elsif tg_op = 'INSERT' or old.status is distinct from new.status then
    new.decided_on := (now() at time zone 'America/Belem')::date;
  else
    new.decided_on := old.decided_on;
  end if;
  return new;
end;
$$;

create trigger wishes_decided_on
  before insert or update on public.wishes
  for each row execute function private.wish_decided_on();

alter table public.wishes enable row level security;

create policy "wishes: dono lê"
  on public.wishes for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "wishes: dono cria"
  on public.wishes for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "wishes: dono altera"
  on public.wishes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "wishes: dono apaga"
  on public.wishes for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "wishes: exige aal2"
  on public.wishes as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

grant select, delete on public.wishes to authenticated;
-- O id pode vir de quem grava (o bot gera o dele, para os botões). O reenvio do
-- mesmo update do Telegram já é barrado antes, pelo claim do update_id.
grant insert (id, title, amount_cents, installment_count, account_id, remind_on)
  on public.wishes to authenticated;
grant update (title, amount_cents, installment_count, account_id, remind_on, status)
  on public.wishes to authenticated;

-- -----------------------------------------------------------------------------
-- 2. O vigia da geladeira (Preguiça), para quem chega e para quem já tem conta
-- -----------------------------------------------------------------------------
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

  -- Vigias do ADR 0009, cada um com o seu personagem, e a geladeira (ADR 0026).
  insert into public.alert_rules (user_id, kind, monitor_key, cadence, weekday, day_of_month, local_time, persona)
  values
    (new.id, 'builtin', 'duplicate_charge', 'realtime', null, null, time '08:00', 'coruja'),
    (new.id, 'builtin', 'unusual_spend', 'daily', null, null, time '20:00', 'onca'),
    (new.id, 'builtin', 'budget_threshold', 'realtime', null, null, time '08:00', 'jabuti'),
    (new.id, 'builtin', 'trends', 'biweekly', null, null, time '09:00', 'arara'),
    (new.id, 'builtin', 'monthly_close', 'monthly', null, 1, time '09:00', 'pirarucu'),
    (new.id, 'builtin', 'wish_check', 'daily', null, null, time '19:00', 'preguica');

  return new;
end;
$$;

insert into public.alert_rules (user_id, kind, monitor_key, cadence, local_time, persona)
select p.user_id, 'builtin', 'wish_check', 'daily', time '19:00', 'preguica'
from public.profiles p
on conflict (user_id, monitor_key) where kind = 'builtin' do nothing;

-- -----------------------------------------------------------------------------
-- 3. Retrato dos vigias com os desejos esperando (sem o nome)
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
    ), '[]'::jsonb)
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. Entrega pelo Telegram: o nome do desejo citado no aviso
-- -----------------------------------------------------------------------------
create or replace function public.claim_telegram_alerts(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alerts jsonb;
begin
  with picked as (
    select p.id
    from private.telegram_pending_alerts(p_user_id) p
    order by p.created_at, p.id
    limit 30
  ),
  claimed as (
    update public.alerts a
    set telegram_sent_at = now()
    from picked
    where a.id = picked.id and a.user_id = p_user_id and a.telegram_sent_at is null
    returning a.id, a.monitor_key, a.payload, a.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'monitorKey', c.monitor_key,
    'payload', c.payload
  ) order by c.created_at, c.id), '[]'::jsonb)
  into v_alerts
  from claimed c;

  return jsonb_build_object(
    'alerts', v_alerts,
    'categories', coalesce((
      select jsonb_object_agg(c.id, c.name)
      from public.categories c
      where c.user_id = p_user_id
        and c.id::text in (
          select jsonb_path_query(x.value -> 'payload', 'lax $.**.categoryId') #>> '{}'
          from jsonb_array_elements(v_alerts) x
        )
    ), '{}'::jsonb),
    'accounts', coalesce((
      select jsonb_object_agg(a.id, a.name)
      from public.accounts a
      where a.user_id = p_user_id
        and a.id::text in (
          select jsonb_path_query(x.value -> 'payload', 'lax $.**.accountId') #>> '{}'
          from jsonb_array_elements(v_alerts) x
        )
    ), '{}'::jsonb),
    'transactions', coalesce((
      select jsonb_object_agg(t.id, t.description)
      from public.transactions t
      where t.user_id = p_user_id
        and t.id::text in (
          select jsonb_path_query(x.value -> 'payload', '$.transactions[*].id') #>> '{}'
          from jsonb_array_elements(v_alerts) x
          union
          select jsonb_path_query(x.value -> 'payload', '$.transactionId') #>> '{}'
          from jsonb_array_elements(v_alerts) x
        )
    ), '{}'::jsonb),
    'wishes', coalesce((
      select jsonb_object_agg(w.id, w.title)
      from public.wishes w
      where w.user_id = p_user_id
        and w.id::text in (
          select jsonb_path_query(x.value -> 'payload', '$.wishId') #>> '{}'
          from jsonb_array_elements(v_alerts) x
        )
    ), '{}'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Funções do bot (ADR 0018): a pessoa vem do chat vinculado, e cada função
-- filtra por p_user_id. Só o service_role executa.
-- -----------------------------------------------------------------------------

-- Cartões ativos com todos os lançamentos (a fatura e o limite começam no
-- saldo inicial, então o histórico precisa vir inteiro). A descrição só vai
-- nas parcelas, para a "linha das parcelas".
create function public.bot_card_snapshot(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'name', a.name,
    'closingDay', a.card_closing_day,
    'dueDay', a.card_due_day,
    'limitCents', a.card_limit_cents,
    'openingBalanceCents', a.opening_balance_cents,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'occurredOn', t.occurred_on,
        'amountCents', t.amount_cents,
        'transferId', t.transfer_id,
        'installmentGroupId', t.installment_group_id,
        'description', case when t.installment_group_id is null then null else t.description end
      ) order by t.occurred_on, t.id)
      from public.transactions t
      where t.user_id = p_user_id and t.account_id = a.id
    ), '[]'::jsonb)
  ) order by a.name), '[]'::jsonb)
  from public.accounts a
  where a.user_id = p_user_id and a.kind = 'credit_card' and a.archived_at is null;
$$;

-- Guarda um desejo vindo do bot. O id vem do servidor: o mesmo pedido não
-- cria dois. Conta de outra pessoa cai no FK composto.
create function public.bot_create_wish(
  p_user_id uuid,
  p_id uuid,
  p_title text,
  p_amount_cents bigint,
  p_installment_count smallint,
  p_account_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.wishes;
begin
  -- Confere antes do insert: a violação de check ecoaria a linha (com o nome do
  -- desejo) no log do banco.
  if p_title is null or char_length(btrim(p_title)) not between 1 and 80
     or p_amount_cents is null or p_amount_cents not between 1 and 100000000000
     or (p_installment_count is not null and p_installment_count not between 1 and 48) then
    raise exception 'desejo inválido' using errcode = '22023';
  end if;
  insert into public.wishes (id, user_id, title, amount_cents, installment_count, account_id)
  values (p_id, p_user_id, btrim(p_title), p_amount_cents, p_installment_count, p_account_id)
  on conflict (id) do nothing;

  select * into v_row from public.wishes where id = p_id and user_id = p_user_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object('id', v_row.id, 'title', v_row.title, 'amountCents', v_row.amount_cents,
    'remindOn', v_row.remind_on, 'status', v_row.status);
end;
$$;

-- Um desejo da pessoa (para o "Ver se cabe"); null = não existe ou é de outra.
create function public.bot_wish(p_user_id uuid, p_wish_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', w.id,
    'title', w.title,
    'amountCents', w.amount_cents,
    'installmentCount', w.installment_count,
    'accountId', w.account_id,
    'status', w.status,
    'remindOn', w.remind_on,
    'decidedOn', w.decided_on
  )
  from public.wishes w
  where w.id = p_wish_id and w.user_id = p_user_id;
$$;

-- Os desejos da pessoa para o /geladeira e o placar: os abertos e os
-- decididos nos últimos 400 dias (o placar é do ano).
create function public.bot_wishes(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', w.id,
    'title', w.title,
    'amountCents', w.amount_cents,
    'status', w.status,
    'remindOn', w.remind_on,
    'decidedOn', w.decided_on
  ) order by w.remind_on, w.id), '[]'::jsonb)
  from public.wishes w
  where w.user_id = p_user_id
    and (w.decided_on is null or w.decided_on >= (now() at time zone 'America/Belem')::date - 400);
$$;

-- Desfazer logo depois de guardar: só apaga o que ainda está esperando.
create function public.bot_undo_wish(p_user_id uuid, p_wish_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.wishes
  where id = p_wish_id and user_id = p_user_id and status = 'waiting';
  get diagnostics v_count = row_count;
  return case when v_count = 1 then 'deleted' else 'missing' end;
end;
$$;

-- Os botões do lembrete: só sai de "esperando" ou "ainda quero". O toque
-- repetido devolve changed = false com o estado atual. Quem decide marca o
-- lembrete como lido (o app para de mostrar como novo).
create function public.bot_decide_wish(p_user_id uuid, p_wish_id uuid, p_status text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.wishes;
  v_changed boolean := false;
begin
  if p_status not in ('still_want', 'gave_up', 'bought') then
    raise exception 'status inválido' using errcode = '22023';
  end if;

  update public.wishes
  set status = p_status
  where id = p_wish_id
    and user_id = p_user_id
    and status in ('waiting', 'still_want')
    and status <> p_status
  returning * into v_row;
  v_changed := found;

  if not v_changed then
    select * into v_row from public.wishes where id = p_wish_id and user_id = p_user_id;
    if not found then
      return null;
    end if;
  else
    update public.alerts
    set read_at = now()
    where user_id = p_user_id
      and monitor_key = 'wish_check'
      and read_at is null
      and payload ->> 'wishId' = p_wish_id::text;
  end if;

  return jsonb_build_object(
    'changed', v_changed,
    'id', v_row.id,
    'title', v_row.title,
    'amountCents', v_row.amount_cents,
    'installmentCount', v_row.installment_count,
    'accountId', v_row.account_id,
    'status', v_row.status,
    'decidedOn', v_row.decided_on
  );
end;
$$;

revoke execute on function public.bot_card_snapshot(uuid) from public, anon, authenticated;
revoke execute on function public.bot_create_wish(uuid, uuid, text, bigint, smallint, uuid) from public, anon, authenticated;
revoke execute on function public.bot_wish(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.bot_wishes(uuid) from public, anon, authenticated;
revoke execute on function public.bot_undo_wish(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.bot_decide_wish(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.bot_card_snapshot(uuid) to service_role;
grant execute on function public.bot_create_wish(uuid, uuid, text, bigint, smallint, uuid) to service_role;
grant execute on function public.bot_wish(uuid, uuid) to service_role;
grant execute on function public.bot_wishes(uuid) to service_role;
grant execute on function public.bot_undo_wish(uuid, uuid) to service_role;
grant execute on function public.bot_decide_wish(uuid, uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Exportação (versão 8): os desejos entram.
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
    'format_version', 8,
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
