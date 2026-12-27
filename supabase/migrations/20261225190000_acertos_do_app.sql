-- Acertos do QA do app (ADR 0051). Só funções e colunas novas: nenhum
-- lançamento existente muda.
--
--   1. "É o mesmo" leva junto a conta paga pelo lançamento à mão.
--   4. O saldo do Telegram para em hoje.
--   5. Fatura de cartão em CSV entra na conta do cartão.
--   6. A exportação ganha a versão nova do formato.
--   7. Conta a pagar: "não é esta cobrança" e "voltou para em aberto" ficam guardados.
--
-- Nesta versão pública faltam os itens 2 e 3 (a fatura automática do cartão Inter,
-- que só existe na instância pessoal).

-- 1. Juntar com o do extrato --------------------------------------------------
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

  -- A conta paga por ele continua paga, agora pelo do extrato (falha B1).
  update public.bill_payments
  set transaction_id = p_imported_id
  where transaction_id = p_manual_id;
  update public.recurring_series
  set transaction_id = p_imported_id
  where transaction_id = p_manual_id;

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

-- 4. Saldo do Telegram: o que está marcado para a frente não é saldo ------------------
create or replace function public.bot_balance_rows(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('accountId', t.account_id, 'amountCents', t.amount_cents)),
    '[]'::jsonb
  )
  from public.transactions t
  join public.accounts a on a.id = t.account_id and a.user_id = t.user_id
  where t.user_id = p_user_id and a.archived_at is null
    and t.occurred_on <= (now() at time zone 'America/Belem')::date;
$$;

-- 5. Fatura de cartão em CSV (o arquivo é lido e tem o sinal acertado no aparelho) --------
create or replace function public.import_transactions(p_account_id uuid, p_format text, p_rows jsonb)
 RETURNS TABLE(new_import_id uuid, inserted_count integer, existing_count integer)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
declare
  v_import_id uuid := gen_random_uuid();
  v_kind text;
  v_total integer;
  v_inserted integer;
  v_first date;
  v_last date;
begin
  if p_format is null or p_format not in ('ofx', 'csv_inter', 'csv_itau', 'csv') then
    raise exception 'import_rows' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'import_rows' using errcode = 'invalid_parameter_value';
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total < 1 or v_total > 5000 then
    raise exception 'import_rows' using errcode = 'invalid_parameter_value';
  end if;

  -- RLS: conta de outra pessoa simplesmente não aparece.
  select a.kind into v_kind
  from public.accounts a
  where a.id = p_account_id and a.archived_at is null;
  if not found then
    raise exception 'import_account' using errcode = 'no_data_found';
  end if;
  if v_kind = 'credit_card' and p_format not in ('ofx', 'csv') then
    raise exception 'import_credit_card' using errcode = 'feature_not_supported';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(import_hash text) where r.import_hash is null
  ) then
    raise exception 'import_rows' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.transactions (
    account_id, category_id, amount_cents, occurred_on, description,
    source, status, import_hash, import_id, bank_description
  )
  select p_account_id, r.category_id, r.amount_cents, r.occurred_on, r.description,
    'import', 'pending_review', r.import_hash, v_import_id, r.description
  from jsonb_to_recordset(p_rows) as r(
    occurred_on date, amount_cents bigint, description text, import_hash text, category_id uuid
  )
  on conflict (user_id, import_hash) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    select min(t.occurred_on), max(t.occurred_on) into v_first, v_last
    from public.transactions t
    where t.import_id = v_import_id;

    insert into public.imports (id, account_id, format, first_date, last_date, rows_total, rows_inserted)
    values (v_import_id, p_account_id, p_format, v_first, v_last, v_total, v_inserted);
  end if;

  return query select
    case when v_inserted > 0 then v_import_id end,
    v_inserted,
    v_total - v_inserted;
end;
$$;

-- 6. Exportação ------------------------------------------------------------------------
create or replace function public.export_my_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
declare
  v_result jsonb;
begin
  perform private.require_aal2();

  select jsonb_build_object(
    'exported_at', now(),
    'format_version', 14,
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

-- 7. Contas a pagar ---------------------------------------------------------------------
-- As cobranças de outro nome que a pessoa já disse que não são esta conta (o mesmo hash de series_key).
alter table public.bills
  add column other_series text[] not null default '{}'::text[]
  check (cardinality(other_series) <= 50 and array_position(other_series, null) is null
    and array_to_string(other_series, ',') ~ '^([0-9a-f]{64}(,[0-9a-f]{64})*)?$');
grant insert (other_series), update (other_series) on public.bills to authenticated;

-- 'open': a pessoa disse que não está paga, e o app para de reconhecer sozinho naquele vencimento.
alter table public.bill_payments drop constraint bill_payments_status_check;
alter table public.bill_payments
  add constraint bill_payments_status_check check (status in ('paid', 'skipped', 'open'));
