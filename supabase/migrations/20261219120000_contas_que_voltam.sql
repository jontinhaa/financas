-- =============================================================================
-- Fatia 15: contas que voltam e raio-X do dinheiro perdido (ADR 0027).
--
-- A detecção das séries (assinatura, aluguel, IPVA) e do dinheiro perdido
-- (juros, multa, tarifa) roda no core, sobre os lançamentos que já existem. O
-- banco guarda só o que a pessoa decidiu: "é conta fixa" ou "ignorar".
--
-- A chave da série vai em hash (sha-256 do id da pessoa com a chave em texto):
-- a chave de um Pix é o nome de uma pessoa, e ele não pode ficar numa tabela
-- que sobrevive ao lançamento apagado. O nome continua só no lançamento.
--
-- Ordem de publicação: as Edge Functions sobem ANTES desta migration. O
-- retrato dos vigias passa a ter "cardAccountIds" e "recurringSeries", e a
-- função antiga recusa campo a mais (schema estrito); a nova aceita o retrato
-- com e sem os campos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Decisões sobre as séries
-- -----------------------------------------------------------------------------
create table public.recurring_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  series_key text not null check (series_key ~ '^[0-9a-f]{64}$'),
  cadence text not null check (cadence in ('monthly', 'yearly')),
  status text not null check (status in ('confirmed', 'ignored')),
  -- Só na conta do ano confirmada: a última cobrança (dia e valor). O
  -- vencimento é a âncora mais um ano, sem reler o histórico.
  anchor_on date,
  amount_cents bigint check (amount_cents between 1 and 100000000000),
  -- O lançamento da âncora, para mostrar o nome no aviso; some com ele.
  transaction_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, series_key, cadence),
  check (cadence = 'yearly' or (anchor_on is null and amount_cents is null and transaction_id is null)),
  check (cadence <> 'yearly' or status <> 'confirmed' or (anchor_on is not null and amount_cents is not null)),
  foreign key (transaction_id, user_id)
    references public.transactions (id, user_id) on delete set null (transaction_id)
);

-- O unique já começa por user_id e atende o retrato dos vigias.
create index recurring_series_transaction_idx
  on public.recurring_series (transaction_id, user_id) where transaction_id is not null;

create trigger recurring_series_set_updated_at
  before update on public.recurring_series
  for each row execute function private.set_updated_at();

alter table public.recurring_series enable row level security;

create policy "recurring_series: dono lê"
  on public.recurring_series for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "recurring_series: dono cria"
  on public.recurring_series for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "recurring_series: dono altera"
  on public.recurring_series for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "recurring_series: dono apaga"
  on public.recurring_series for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "recurring_series: exige aal2"
  on public.recurring_series as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- Apagar a decisão é o "Desfazer" e o "Tirar da lista".
grant select, delete on public.recurring_series to authenticated;
grant insert (series_key, cadence, status, anchor_on, amount_cents, transaction_id)
  on public.recurring_series to authenticated;
grant update (status, anchor_on, amount_cents, transaction_id)
  on public.recurring_series to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Os vigias novos (Boto, Formiga e Morcego), para quem chega e quem já tem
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

  -- Vigias do ADR 0009, cada um com o seu personagem, a geladeira (ADR 0026) e
  -- as contas que voltam (ADR 0027).
  insert into public.alert_rules (user_id, kind, monitor_key, cadence, weekday, day_of_month, local_time, persona)
  values
    (new.id, 'builtin', 'duplicate_charge', 'realtime', null, null, time '08:00', 'coruja'),
    (new.id, 'builtin', 'unusual_spend', 'daily', null, null, time '20:00', 'onca'),
    (new.id, 'builtin', 'budget_threshold', 'realtime', null, null, time '08:00', 'jabuti'),
    (new.id, 'builtin', 'trends', 'biweekly', null, null, time '09:00', 'arara'),
    (new.id, 'builtin', 'monthly_close', 'monthly', null, 1, time '09:00', 'pirarucu'),
    (new.id, 'builtin', 'wish_check', 'daily', null, null, time '19:00', 'preguica'),
    (new.id, 'builtin', 'recurring_change', 'realtime', null, null, time '08:00', 'boto'),
    (new.id, 'builtin', 'annual_bill', 'daily', null, null, time '09:00', 'formiga'),
    (new.id, 'builtin', 'fee_spotted', 'realtime', null, null, time '08:00', 'morcego');

  return new;
end;
$$;

insert into public.alert_rules (user_id, kind, monitor_key, cadence, local_time, persona)
select p.user_id, 'builtin', v.monitor_key, v.cadence, v.local_time, v.persona
from public.profiles p
cross join (values
  ('recurring_change', 'realtime', time '08:00', 'boto'),
  ('annual_bill', 'daily', time '09:00', 'formiga'),
  ('fee_spotted', 'realtime', time '08:00', 'morcego')
) as v (monitor_key, cadence, local_time, persona)
on conflict (user_id, monitor_key) where kind = 'builtin' do nothing;

-- -----------------------------------------------------------------------------
-- 3. Retrato dos vigias com as contas de cartão e as decisões sobre as séries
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
    ), '[]'::jsonb)
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. Exportação (versão 9): as decisões sobre as séries entram.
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
    'format_version', 9,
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
