-- =============================================================================
-- Fatia 6a: painel do mês, orçamento e reembolsos (ADR 0016).
--
-- O painel não guarda nada calculado: o core soma tudo a partir dos
-- lançamentos, dos tetos (budgets, desde a fatia 2) e dos reembolsos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Reembolsos a receber ("Ana me deve R$ 40 do almoço")
-- Cada reembolso nasce de um gasto. A parte reembolsável não conta como gasto
-- e a receita que quita o reembolso não conta como receita (ADR 0016).
-- Recebido fora do app (dinheiro na mão): settled_on preenchido, sem
-- lançamento de quitação.
-- -----------------------------------------------------------------------------
create table public.reimbursements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  expense_transaction_id uuid not null,
  -- Nome de quem deve, como a pessoa escreveu. Fica só no banco: nunca vai
  -- para a IA, para o bot nem para log (regra 5 do AGENTS.md).
  debtor_name text not null check (char_length(btrim(debtor_name)) between 1 and 60),
  amount_cents bigint not null check (amount_cents between 1 and 100000000000),
  settled_on date check (settled_on >= date '2000-01-01'),
  settled_transaction_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (settled_transaction_id is null or settled_on is not null),
  foreign key (expense_transaction_id, user_id)
    references public.transactions (id, user_id) on delete cascade,
  -- Apagar a receita que quitou reabre o reembolso (trigger abaixo).
  foreign key (settled_transaction_id, user_id)
    references public.transactions (id, user_id) on delete set null (settled_transaction_id)
);

create index reimbursements_expense_idx on public.reimbursements (expense_transaction_id, user_id);
create index reimbursements_settled_idx
  on public.reimbursements (settled_transaction_id, user_id)
  where settled_transaction_id is not null;
create index reimbursements_open_idx on public.reimbursements (user_id) where settled_on is null;

create trigger reimbursements_set_updated_at
  before update on public.reimbursements
  for each row execute function private.set_updated_at();

alter table public.reimbursements enable row level security;

create policy "reimbursements: dono lê"
  on public.reimbursements for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "reimbursements: dono cria"
  on public.reimbursements for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "reimbursements: dono altera"
  on public.reimbursements for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "reimbursements: dono apaga"
  on public.reimbursements for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "reimbursements: exige aal2"
  on public.reimbursements as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

grant select, delete on public.reimbursements to authenticated;
grant insert (expense_transaction_id, debtor_name, amount_cents, settled_on, settled_transaction_id)
  on public.reimbursements to authenticated;
-- expense_transaction_id entra no UPDATE só para o "É o mesmo" (seção 5)
-- passar os reembolsos do lançamento manual para o importado. Apontar para
-- outro gasto não fura nada: o FK composto e a conferência adiada valem igual.
grant update (expense_transaction_id, debtor_name, amount_cents, settled_on, settled_transaction_id)
  on public.reimbursements to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Data da quitação
-- Quitado por um lançamento: a data é a dele. Lançamento de quitação apagado
-- (o FK zera a coluna): o reembolso volta a ficar em aberto.
-- -----------------------------------------------------------------------------
create function private.reimbursement_settlement_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.settled_transaction_id is not null then
    select t.occurred_on into new.settled_on
    from public.transactions t
    where t.id = new.settled_transaction_id and t.user_id = new.user_id;
  elsif tg_op = 'UPDATE'
    and old.settled_transaction_id is not null
    and new.settled_on is not distinct from old.settled_on then
    new.settled_on := null;
  end if;
  return new;
end;
$$;

create trigger reimbursements_settlement_date
  before insert or update on public.reimbursements
  for each row execute function private.reimbursement_settlement_date();

-- A data da receita mudou: a quitação acompanha.
create function private.sync_reimbursement_settlement_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.reimbursements r
  set settled_on = new.occurred_on
  where r.user_id = new.user_id and r.settled_transaction_id = new.id;
  return null;
end;
$$;

create trigger transactions_sync_reimbursement_date
  after update of occurred_on on public.transactions
  for each row when (old.occurred_on is distinct from new.occurred_on)
  execute function private.sync_reimbursement_settlement_date();

-- -----------------------------------------------------------------------------
-- 3. Integridade dos valores (adiado para o fim da transação)
-- - O gasto de origem é uma saída comum (não transferência) e a soma dos
--   reembolsos dele não passa do valor do gasto.
-- - A receita que quita é uma entrada comum e a soma do que ela quitou não
--   passa do valor dela.
-- Vale também quando o lançamento muda de valor depois.
-- Função de trigger sem chamar outra função: authenticated não tem EXECUTE em
-- nada de private (ADR 0012).
-- -----------------------------------------------------------------------------
create function private.check_reimbursements()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_id uuid;
  v_user_id uuid := coalesce(new.user_id, old.user_id);
  v_amount bigint;
  v_transfer uuid;
  v_owed bigint;
  v_settled bigint;
begin
  if tg_table_name = 'reimbursements' then
    v_ids := array[new.expense_transaction_id, new.settled_transaction_id];
  else
    v_ids := array[new.id];
  end if;

  foreach v_id in array v_ids loop
    continue when v_id is null;

    -- Trava o lançamento: duas gravações ao mesmo tempo sobre o mesmo gasto
    -- (duas abas, app e bot) esperam uma pela outra, e a soma abaixo já vê a
    -- primeira. Sem a trava, cada uma somaria sem a outra e as duas passariam.
    select t.amount_cents, t.transfer_id into v_amount, v_transfer
    from public.transactions t
    where t.id = v_id and t.user_id = v_user_id
    for update;
    -- Lançamento apagado no meio da transação: o FK cuida dos reembolsos.
    continue when not found;

    select coalesce(sum(r.amount_cents), 0) into v_owed
    from public.reimbursements r
    where r.user_id = v_user_id and r.expense_transaction_id = v_id;

    select coalesce(sum(r.amount_cents), 0) into v_settled
    from public.reimbursements r
    where r.user_id = v_user_id and r.settled_transaction_id = v_id;

    if v_owed > 0 and (v_transfer is not null or v_amount >= 0 or v_owed > -v_amount) then
      raise exception 'reimbursement_over_expense' using errcode = 'check_violation',
        detail = 'O reembolso sai de um gasto comum e não passa do valor dele.';
    end if;

    if v_settled > 0 and (v_transfer is not null or v_amount <= 0 or v_settled > v_amount) then
      raise exception 'reimbursement_over_income' using errcode = 'check_violation',
        detail = 'A quitação é uma entrada comum e não passa do valor dela.';
    end if;
  end loop;
  return null;
end;
$$;

create constraint trigger reimbursements_check_amounts
  after insert or update on public.reimbursements
  deferrable initially deferred
  for each row execute function private.check_reimbursements();

create constraint trigger transactions_check_reimbursements
  after update of amount_cents, transfer_id on public.transactions
  deferrable initially deferred
  for each row when (old.amount_cents is distinct from new.amount_cents
    or old.transfer_id is distinct from new.transfer_id)
  execute function private.check_reimbursements();

-- -----------------------------------------------------------------------------
-- 4. Definir o teto do orçamento
-- O teto vale do mês escolhido em diante (ADR 0016); zero tira o teto dali
-- em diante. Pela API, o upsert esbarraria no grant de colunas (o UPDATE só
-- libera planned_cents), então a gravação passa por esta função.
-- -----------------------------------------------------------------------------
create function public.set_budget(p_category_id uuid, p_month date, p_planned_cents bigint)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
begin
  if p_month is null or extract(day from p_month) <> 1
    or p_planned_cents is null or p_planned_cents not between 0 and 100000000000 then
    raise exception 'budget_invalid' using errcode = 'invalid_parameter_value';
  end if;

  perform 1 from public.categories c
  where c.id = p_category_id and c.user_id = v_user_id and c.kind = 'expense';
  if not found then
    raise exception 'budget_category' using errcode = 'no_data_found';
  end if;

  insert into public.budgets (category_id, month, planned_cents)
  values (p_category_id, p_month, p_planned_cents)
  on conflict (user_id, category_id, month)
    do update set planned_cents = excluded.planned_cents;
end;
$$;

grant execute on function public.set_budget(uuid, date, bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. "É o mesmo" leva os reembolsos junto
-- A mesclagem apaga o lançamento manual. Sem isto, o cascade apagaria os
-- reembolsos dele (e a quitação feita por ele seria reaberta). Os dois lados
-- têm a mesma conta e o mesmo valor (merge_mismatch), então as somas não mudam.
-- O resto é igual à versão da fatia 5.
-- -----------------------------------------------------------------------------
create or replace function public.merge_manual_duplicate(
  p_imported_id uuid,
  p_manual_id uuid,
  p_category_id uuid default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_imported public.transactions%rowtype;
  v_manual public.transactions%rowtype;
  v_category uuid;
begin
  select * into v_imported from public.transactions where id = p_imported_id;
  select * into v_manual from public.transactions where id = p_manual_id;
  if v_imported.id is null or v_manual.id is null
    or v_imported.source <> 'import' or v_manual.source = 'import'
    or v_imported.status <> 'pending_review'
    or v_imported.account_id <> v_manual.account_id
    or v_imported.amount_cents <> v_manual.amount_cents then
    raise exception 'merge_mismatch' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.transaction_tags (transaction_id, tag_id)
  select p_imported_id, tt.tag_id from public.transaction_tags tt where tt.transaction_id = p_manual_id
  on conflict do nothing;

  update public.reimbursements
  set expense_transaction_id = p_imported_id
  where expense_transaction_id = p_manual_id;
  update public.reimbursements
  set settled_transaction_id = p_imported_id
  where settled_transaction_id = p_manual_id;

  if v_manual.transfer_id is not null then
    update public.transactions
    set transfer_id = v_manual.transfer_id, category_id = null, status = 'confirmed'
    where id = p_imported_id;
    delete from public.transactions where id = p_manual_id;
    return true;
  end if;

  v_category := coalesce(p_category_id, v_manual.category_id);
  delete from public.transactions where id = p_manual_id;

  if v_manual.installment_group_id is not null then
    update public.transactions
    set installment_group_id = v_manual.installment_group_id,
        installment_number = v_manual.installment_number,
        installment_count = v_manual.installment_count
    where id = p_imported_id;
  end if;

  if v_category is not null then
    update public.transactions
    set category_id = v_category, status = 'confirmed'
    where id = p_imported_id;
  end if;

  return v_category is not null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Exportar meus dados: entram os reembolsos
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
    'format_version', 4,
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
    'telegram_link', (select jsonb_build_object('chat_id', l.chat_id, 'linked_at', l.linked_at) from public.telegram_links l),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;
