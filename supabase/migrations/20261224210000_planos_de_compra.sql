-- =============================================================================
-- Planos de compra (ADR 0042): o desejo da geladeira (ADR 0026) ganha detalhes
-- para virar plano, com fila, depósitos e a meta do Fechamento (ADR 0028).
--
-- - purchase_plans é 1:1 com wishes: nome, preço, status e o lembrete da
--   Preguiça continuam no desejo. Não há um segundo cadastro de vontades.
-- - Nada calculado fica no banco, fora um retrato pequeno do último resultado
--   (last_snapshot), só para dizer quanto a data andou.
-- - O app só anota os depósitos: a transferência a pessoa faz no banco.
-- - bot_card_snapshot passa a mandar qual parcela é e quantas são, para o
--   "Cabe no bolso?" contar as que o banco ainda não trouxe.
--
-- Ordem de publicação: as Edge Functions sobem ANTES desta migration. A nova
-- aceita o retrato dos cartões com e sem os dois campos. Em produção, quem
-- aplica é o Jhonatan, depois do merge.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. O plano
-- -----------------------------------------------------------------------------
create table public.purchase_plans (
  wish_id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null
    check (kind in ('car', 'motorcycle', 'trip', 'electronics', 'home_item', 'course', 'property', 'generic')),
  -- 1 = o primeiro da fila. Pode repetir: o empate segue a ordem de criação.
  priority smallint not null default 1 check (priority between 1 and 99),
  -- De onde veio o preço (wishes.amount_cents) e o dia em que ele valia.
  price_source text not null default 'typed' check (price_source in ('typed', 'fipe', 'store', 'quote')),
  price_as_of date not null default ((now() at time zone 'America/Belem')::date),
  target_month date check (extract(day from target_month) = 1),
  target_is_firm boolean not null default false,
  trade_in_cents bigint not null default 0 check (trade_in_cents between 0 and 100000000000),
  saved_elsewhere_cents bigint not null default 0 check (saved_elsewhere_cents between 0 and 100000000000),
  chosen_monthly_cents bigint check (chosen_monthly_cents between 1 and 100000000000),
  -- Custos corrigidos e propostas recebidas. O core confere campo a campo
  -- (planDetailsSchema e planOffersSchema); o banco garante a forma e o tamanho.
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 4000),
  offers jsonb not null default '[]' check (jsonb_typeof(offers) = 'array' and pg_column_size(offers) <= 4000),
  last_snapshot jsonb
    check (last_snapshot is null or (jsonb_typeof(last_snapshot) = 'object' and pg_column_size(last_snapshot) <= 1000)),
  last_notified_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wish_id, user_id),
  foreign key (wish_id, user_id) references public.wishes (id, user_id) on delete cascade
);

create index purchase_plans_user_idx on public.purchase_plans (user_id, priority, created_at);

create trigger purchase_plans_set_updated_at
  before update on public.purchase_plans
  for each row execute function private.set_updated_at();

alter table public.purchase_plans enable row level security;

create policy "purchase_plans: dono lê"
  on public.purchase_plans for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "purchase_plans: dono cria"
  on public.purchase_plans for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "purchase_plans: dono altera"
  on public.purchase_plans for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "purchase_plans: dono apaga"
  on public.purchase_plans for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "purchase_plans: exige aal2"
  on public.purchase_plans as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null);

grant select, delete on public.purchase_plans to authenticated;
grant insert (wish_id, kind, priority, price_source, price_as_of, target_month, target_is_firm,
  trade_in_cents, saved_elsewhere_cents, chosen_monthly_cents, details, offers)
  on public.purchase_plans to authenticated;
grant update (kind, priority, price_source, price_as_of, target_month, target_is_firm,
  trade_in_cents, saved_elsewhere_cents, chosen_monthly_cents, details, offers,
  last_snapshot, last_notified_on)
  on public.purchase_plans to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Depósitos: o que a pessoa separou (positivo) ou tirou (negativo)
-- O id vem de quem grava: tocar duas vezes, ou tentar de novo depois de uma
-- queda de rede, não separa dobrado. Desfazer é apagar a linha.
-- -----------------------------------------------------------------------------
create table public.purchase_plan_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  wish_id uuid not null,
  amount_cents bigint not null
    check (amount_cents <> 0 and amount_cents between -100000000000 and 100000000000),
  happened_on date not null default ((now() at time zone 'America/Belem')::date),
  created_at timestamptz not null default now(),
  foreign key (wish_id, user_id) references public.purchase_plans (wish_id, user_id) on delete cascade
);

create index purchase_plan_deposits_plan_idx on public.purchase_plan_deposits (wish_id, user_id);
create index purchase_plan_deposits_user_idx on public.purchase_plan_deposits (user_id, happened_on);

alter table public.purchase_plan_deposits enable row level security;

create policy "purchase_plan_deposits: dono lê"
  on public.purchase_plan_deposits for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "purchase_plan_deposits: dono cria"
  on public.purchase_plan_deposits for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "purchase_plan_deposits: dono apaga"
  on public.purchase_plan_deposits for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "purchase_plan_deposits: exige aal2"
  on public.purchase_plan_deposits as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null);

grant select, delete on public.purchase_plan_deposits to authenticated;
grant insert (id, wish_id, amount_cents, happened_on) on public.purchase_plan_deposits to authenticated;

-- -----------------------------------------------------------------------------
-- 3. A meta do Fechamento pode ser a de um plano: a sobra do mês conta nele
-- -----------------------------------------------------------------------------
alter table public.goals
  add column wish_id uuid,
  add constraint goals_wish_id_key unique (wish_id),
  add constraint goals_wish_id_user_id_fkey
    foreign key (wish_id, user_id) references public.purchase_plans (wish_id, user_id)
    on delete set null (wish_id);

grant insert (wish_id), update (wish_id) on public.goals to authenticated;

-- -----------------------------------------------------------------------------
-- 4. O que a pessoa responde uma vez e vale para todos os planos
-- null = o core usa o histórico (renda e gasto) ou o padrão (reserva).
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column plan_reserve_months smallint check (plan_reserve_months between 1 and 24),
  add column plan_income_cents bigint check (plan_income_cents between 1 and 100000000000),
  add column plan_spending_cents bigint check (plan_spending_cents between 1 and 100000000000);

grant update (plan_reserve_months, plan_income_cents, plan_spending_cents)
  on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Retrato dos cartões com o número da parcela
-- (o grant só para o service_role, da geladeira, continua valendo)
-- -----------------------------------------------------------------------------
create or replace function public.bot_card_snapshot(p_user_id uuid)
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
        'installmentNumber', t.installment_number,
        'installmentCount', t.installment_count,
        'description', case when t.installment_group_id is null then null else t.description end
      ) order by t.occurred_on, t.id)
      from public.transactions t
      where t.user_id = p_user_id and t.account_id = a.id
    ), '[]'::jsonb)
  ) order by a.name), '[]'::jsonb)
  from public.accounts a
  where a.user_id = p_user_id and a.kind = 'credit_card' and a.archived_at is null;
$$;

-- -----------------------------------------------------------------------------
-- 6. Exportação (versão 12): planos e depósitos entram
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
    'format_version', 12,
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
    'purchase_plans', coalesce((select jsonb_agg(to_jsonb(pp) order by pp.created_at) from public.purchase_plans pp), '[]'),
    'purchase_plan_deposits', coalesce((select jsonb_agg(to_jsonb(d) order by d.happened_on, d.created_at) from public.purchase_plan_deposits d), '[]'),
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
    'connector_grants', private.mcp_grants_export(),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;
