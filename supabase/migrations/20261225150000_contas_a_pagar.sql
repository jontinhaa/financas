-- =============================================================================
-- Contas a pagar (ADR 0048): a conta com vencimento que a pessoa cadastra, o
-- "paguei" de cada mês, e o reembolso recebido em partes.
--
-- - bills é o compromisso; cada vencimento é calculado pelo core. O banco só
--   guarda o que a pessoa disse de um vencimento (bill_payments).
-- - series_key é o mesmo hash de recurring_series (ADR 0027): liga a conta às
--   cobranças que chegam pelo extrato, sem guardar o nome de quem recebe.
-- - Nenhum lançamento existente muda.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. A conta
-- -----------------------------------------------------------------------------
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- Quanto costuma ser. Na de valor variável, é o ponto de partida.
  amount_cents bigint not null check (amount_cents between 1 and 100000000000),
  varies boolean not null default false,
  cadence text not null check (cadence in ('once', 'monthly', 'yearly')),
  -- O primeiro vencimento. Os outros caem no mesmo dia (no último, se o mês é curto).
  first_due_on date not null check (first_due_on between date '2000-01-01' and date '2100-12-31'),
  ends_on date check (ends_on >= first_due_on),
  category_id uuid,
  account_id uuid,
  series_key text check (series_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (category_id, user_id) references public.categories (id, user_id)
    on delete set null (category_id),
  foreign key (account_id, user_id) references public.accounts (id, user_id)
    on delete set null (account_id)
);

create index bills_user_idx on public.bills (user_id, created_at);
create index bills_category_idx on public.bills (category_id, user_id) where category_id is not null;
create index bills_account_idx on public.bills (account_id, user_id) where account_id is not null;

create trigger bills_set_updated_at
  before update on public.bills
  for each row execute function private.set_updated_at();

alter table public.bills enable row level security;

create policy "bills: dono lê"
  on public.bills for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "bills: dono cria"
  on public.bills for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "bills: dono altera"
  on public.bills for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "bills: dono apaga"
  on public.bills for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "bills: exige aal2"
  on public.bills as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null);

grant select, delete on public.bills to authenticated;
grant insert (id, name, amount_cents, varies, cadence, first_due_on, ends_on, category_id, account_id, series_key)
  on public.bills to authenticated;
-- O id entra porque o "cria ou troca" do app grava a linha inteira de uma vez.
grant update (id, name, amount_cents, varies, cadence, first_due_on, ends_on, category_id, account_id, series_key)
  on public.bills to authenticated;

-- -----------------------------------------------------------------------------
-- 2. O que a pessoa disse de um vencimento: paguei, ou neste mês não tem
-- -----------------------------------------------------------------------------
create table public.bill_payments (
  bill_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  due_on date not null,
  status text not null check (status in ('paid', 'skipped')),
  -- O lançamento que pagou. Apagado o lançamento, o "paguei" cai junto: sem
  -- ele, o vencimento volta a aparecer.
  transaction_id uuid,
  created_at timestamptz not null default now(),
  primary key (bill_id, due_on),
  check (transaction_id is null or status = 'paid'),
  foreign key (bill_id, user_id) references public.bills (id, user_id) on delete cascade,
  foreign key (transaction_id, user_id) references public.transactions (id, user_id) on delete cascade
);

create index bill_payments_user_idx on public.bill_payments (user_id, due_on);
create index bill_payments_transaction_idx on public.bill_payments (transaction_id, user_id)
  where transaction_id is not null;

alter table public.bill_payments enable row level security;

create policy "bill_payments: dono lê"
  on public.bill_payments for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "bill_payments: dono cria"
  on public.bill_payments for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "bill_payments: dono altera"
  on public.bill_payments for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "bill_payments: dono apaga"
  on public.bill_payments for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "bill_payments: exige aal2"
  on public.bill_payments as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'aal') = 'aal2' and (select auth.jwt() ->> 'client_id') is null);

grant select, delete on public.bill_payments to authenticated;
grant insert (bill_id, due_on, status, transaction_id) on public.bill_payments to authenticated;
grant update (bill_id, due_on, status, transaction_id) on public.bill_payments to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Recebi uma parte: o que veio vira um reembolso quitado e o resto segue
-- em aberto, na mesma transação. p_expected_cents é o valor que a pessoa via:
-- repetir o pedido depois de uma queda não desconta duas vezes.
-- -----------------------------------------------------------------------------
create function public.receive_reimbursement_part(
  p_id uuid,
  p_expected_cents bigint,
  p_received_cents bigint,
  p_transaction_id uuid default null,
  p_on date default null
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_row public.reimbursements;
begin
  perform private.require_aal2();
  if p_received_cents is null or p_received_cents < 1 or p_received_cents >= p_expected_cents then
    raise exception 'valor recebido inválido' using errcode = '22023';
  end if;
  if (p_transaction_id is null) = (p_on is null) then
    raise exception 'diga por onde recebeu' using errcode = '22023';
  end if;

  update public.reimbursements r
  set amount_cents = r.amount_cents - p_received_cents
  where r.id = p_id and r.user_id = (select auth.uid())
    and r.settled_on is null and r.amount_cents = p_expected_cents
  returning r.* into v_row;
  if not found then
    raise exception 'reembolso não encontrado' using errcode = 'P0002';
  end if;

  insert into public.reimbursements
    (expense_transaction_id, debtor_name, amount_cents, settled_on, settled_transaction_id)
  values (v_row.expense_transaction_id, v_row.debtor_name, p_received_cents, p_on, p_transaction_id);
end;
$$;

revoke all on function public.receive_reimbursement_part(uuid, bigint, bigint, uuid, date) from public, anon;
grant execute on function public.receive_reimbursement_part(uuid, bigint, bigint, uuid, date) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Exportação (versão 13): contas e pagamentos entram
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
    'format_version', 13,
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
    'bills', coalesce((select jsonb_agg(to_jsonb(bl) order by bl.created_at) from public.bills bl), '[]'),
    'bill_payments', coalesce((select jsonb_agg(to_jsonb(bp) order by bp.due_on, bp.created_at) from public.bill_payments bp), '[]'),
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
