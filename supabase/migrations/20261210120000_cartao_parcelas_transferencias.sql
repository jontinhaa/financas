-- =============================================================================
-- Fatia 5: cartão de crédito, parcelas e pagamento de fatura (ADR 0015).
--
-- A fatura não é guardada: o core calcula a partir das datas e destes dias.
-- Toda função é security invoker: roda como a pessoa, com a RLS e a
-- exigência de aal2 valendo em cada tabela que ela toca.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Configuração do cartão, em colunas da própria conta
-- Conta cartão tem fechamento e vencimento (dias diferentes); as outras não
-- têm nada disso. O limite é opcional (null = não informado).
-- -----------------------------------------------------------------------------
alter table public.accounts
  add column card_closing_day smallint check (card_closing_day between 1 and 31),
  add column card_due_day smallint check (card_due_day between 1 and 31),
  add column card_limit_cents bigint check (card_limit_cents between 0 and 100000000000);

-- Cartões criados antes desta fatia (só existem em bancos de desenvolvimento)
-- ganham dias provisórios; a pessoa confere na tela da conta.
update public.accounts
set card_closing_day = 1, card_due_day = 10
where kind = 'credit_card';

alter table public.accounts
  add constraint accounts_card_settings_check check (
    case
      when kind = 'credit_card' then
        card_closing_day is not null and card_due_day is not null
        and card_closing_day <> card_due_day
      else
        card_closing_day is null and card_due_day is null and card_limit_cents is null
    end
  );

grant insert (card_closing_day, card_due_day, card_limit_cents) on public.accounts to authenticated;
grant update (card_closing_day, card_due_day, card_limit_cents) on public.accounts to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Parcelas e transferências em transactions
-- Parcelas: um lançamento por fatura, ligados pelo grupo (sem tabela própria,
-- ADR 0015). Transferência: duas pernas com o mesmo transfer_id, fora dos
-- totais de gasto e receita, sem categoria.
-- -----------------------------------------------------------------------------
alter table public.transactions
  add column transfer_id uuid,
  add column installment_group_id uuid,
  add column installment_number smallint,
  add column installment_count smallint,
  add constraint transactions_installment_check check (
    (installment_group_id is null and installment_number is null and installment_count is null)
    or (
      installment_group_id is not null
      and installment_count between 2 and 48
      and installment_number between 1 and installment_count
    )
  ),
  add constraint transactions_transfer_check check (
    transfer_id is null
    or (category_id is null and installment_group_id is null and status = 'confirmed')
  );

create unique index transactions_installment_key
  on public.transactions (user_id, installment_group_id, installment_number)
  where installment_group_id is not null;
create index transactions_transfer_idx
  on public.transactions (user_id, transfer_id)
  where transfer_id is not null;

-- As RPCs desta migration rodam como a pessoa e por isso precisam do grant.
-- Gravar direto pela API não fura nada: o check acima e o trigger adiado da
-- transferência valem do mesmo jeito.
grant insert (transfer_id, installment_group_id, installment_number, installment_count)
  on public.transactions to authenticated;
-- "É o mesmo" passa a perna da transferência ou a parcela para o importado.
grant update (transfer_id, installment_group_id, installment_number, installment_count)
  on public.transactions to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Integridade da transferência
-- No fim da transação (adiado), cada transfer_id tem exatamente duas pernas,
-- em contas diferentes, que somam zero. Zero pernas também vale (as duas
-- saíram). As funções são security invoker: enxergam só as linhas da pessoa,
-- e o filtro por user_id deixa isso explícito.
-- -----------------------------------------------------------------------------
-- Função de trigger, sem chamar outra função: o papel authenticated não tem
-- EXECUTE em nada de private (ADR 0012), e disparar trigger não pede isso.
create function private.check_transfer()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_transfer_id uuid;
  v_user_id uuid;
  v_legs integer;
  v_accounts integer;
  v_sum bigint;
begin
  foreach v_transfer_id in array array[
    new.transfer_id,
    case when tg_op = 'UPDATE' and old.transfer_id is distinct from new.transfer_id
      then old.transfer_id end
  ] loop
    continue when v_transfer_id is null;
    v_user_id := case when v_transfer_id = new.transfer_id then new.user_id else old.user_id end;

    select count(*), count(distinct t.account_id), coalesce(sum(t.amount_cents), 0)
    into v_legs, v_accounts, v_sum
    from public.transactions t
    where t.user_id = v_user_id and t.transfer_id = v_transfer_id;

    if v_legs <> 0 and (v_legs <> 2 or v_accounts <> 2 or v_sum <> 0) then
      raise exception 'transfer_unbalanced' using errcode = 'check_violation',
        detail = 'Uma transferência tem duas pernas, em contas diferentes, que somam zero.';
    end if;
  end loop;
  return null;
end;
$$;

create constraint trigger transactions_check_transfer_insert
  after insert on public.transactions
  deferrable initially deferred
  for each row when (new.transfer_id is not null)
  execute function private.check_transfer();

create constraint trigger transactions_check_transfer_update
  after update of transfer_id, amount_cents, account_id on public.transactions
  deferrable initially deferred
  for each row when (old.transfer_id is not null or new.transfer_id is not null)
  execute function private.check_transfer();

-- Excluir uma perna exclui a outra. Só apaga quando sobrou exatamente uma:
-- no "é o mesmo", o importado já herdou o transfer_id antes de o manual sair,
-- e as duas pernas que ficam continuam valendo.
-- security definer: a exclusão da conta apaga em cascata a partir de
-- auth.users, com o papel do Auth, que não lê public.transactions. Seguro
-- porque só mexe nas linhas do mesmo user_id da perna que já saiu (quem a
-- apagou podia apagá-la) e ninguém chama a função direto (sem EXECUTE).
create function private.delete_lone_transfer_leg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (
    select count(*) from public.transactions t
    where t.user_id = old.user_id and t.transfer_id = old.transfer_id
  ) = 1 then
    delete from public.transactions t
    where t.user_id = old.user_id and t.transfer_id = old.transfer_id;
  end if;
  return null;
end;
$$;

create trigger transactions_delete_transfer_partner
  after delete on public.transactions
  for each row when (old.transfer_id is not null)
  execute function private.delete_lone_transfer_leg();
-- Sem grant de EXECUTE nas funções de trigger (mesmo padrão do set_updated_at).

-- -----------------------------------------------------------------------------
-- 4. Transferir entre contas (o pagamento da fatura usa esta)
-- Valor sempre positivo: sai de p_from, entra em p_to. Devolve o transfer_id.
-- -----------------------------------------------------------------------------
create function public.create_transfer(
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount_cents bigint,
  p_occurred_on date,
  p_description text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_transfer_id uuid := gen_random_uuid();
begin
  if p_from_account_id is null or p_to_account_id is null
    or p_from_account_id = p_to_account_id
    or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'transfer_invalid' using errcode = 'invalid_parameter_value';
  end if;

  -- RLS: conta de outra pessoa simplesmente não aparece.
  if (
    select count(*) from public.accounts a
    where a.id in (p_from_account_id, p_to_account_id) and a.archived_at is null
  ) <> 2 then
    raise exception 'transfer_account' using errcode = 'no_data_found';
  end if;

  insert into public.transactions (
    account_id, amount_cents, occurred_on, description, source, status, transfer_id
  )
  values
    (p_from_account_id, -p_amount_cents, p_occurred_on, p_description, 'manual', 'confirmed', v_transfer_id),
    (p_to_account_id, p_amount_cents, p_occurred_on, p_description, 'manual', 'confirmed', v_transfer_id);

  return v_transfer_id;
end;
$$;

revoke execute on function public.create_transfer(uuid, uuid, bigint, date, text) from public, anon;
grant execute on function public.create_transfer(uuid, uuid, bigint, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Compra parcelada
-- p_parcels: [{occurred_on, amount_cents}], na ordem das parcelas, já
-- calculadas pelo core (valor e data de cada uma, regra 7 do AGENTS.md). Aqui
-- só conferimos o que não pode passar: conta cartão ativa, 2 a 48 parcelas,
-- todas de compra (negativas). Devolve o id do grupo.
-- -----------------------------------------------------------------------------
create function public.create_installment_purchase(
  p_account_id uuid,
  p_description text,
  p_parcels jsonb,
  p_category_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_group_id uuid := gen_random_uuid();
  v_count integer;
begin
  if jsonb_typeof(p_parcels) is distinct from 'array' then
    raise exception 'installment_rows' using errcode = 'invalid_parameter_value';
  end if;
  v_count := jsonb_array_length(p_parcels);
  if v_count < 2 or v_count > 48 then
    raise exception 'installment_rows' using errcode = 'invalid_parameter_value';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_parcels) as r(amount_cents bigint)
    where r.amount_cents is null or r.amount_cents >= 0
  ) then
    raise exception 'installment_rows' using errcode = 'invalid_parameter_value';
  end if;

  if not exists (
    select 1 from public.accounts a
    where a.id = p_account_id and a.archived_at is null and a.kind = 'credit_card'
  ) then
    raise exception 'installment_account' using errcode = 'no_data_found';
  end if;

  insert into public.transactions (
    account_id, category_id, amount_cents, occurred_on, description, source, status,
    installment_group_id, installment_number, installment_count
  )
  select p_account_id, p_category_id, r.amount_cents, r.occurred_on, p_description,
    'manual', 'confirmed', v_group_id, r.ord, v_count
  from rows from (jsonb_to_recordset(p_parcels) as (occurred_on date, amount_cents bigint))
    with ordinality as r(occurred_on, amount_cents, ord);

  return v_group_id;
end;
$$;

revoke execute on function public.create_installment_purchase(uuid, text, jsonb, uuid) from public, anon;
grant execute on function public.create_installment_purchase(uuid, text, jsonb, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Importar: a conta cartão passa a aceitar a fatura em OFX (ADR 0015).
-- CSV de cartão continua recusado até haver um arquivo real de exemplo.
-- O resto é igual à versão da fatia 4.
-- -----------------------------------------------------------------------------
create or replace function public.import_transactions(p_account_id uuid, p_format text, p_rows jsonb)
returns table (new_import_id uuid, inserted_count integer, existing_count integer)
language plpgsql
security invoker
set search_path = ''
as $$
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
  if v_kind = 'credit_card' and p_format <> 'ofx' then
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

-- -----------------------------------------------------------------------------
-- 7. "É o mesmo" com transferência ou parcela (ADR 0015)
-- Manual que é perna de transferência: o importado herda o transfer_id (antes
-- de o manual sair, senão o trigger apagaria a outra perna) e fica sem
-- categoria. Manual que é parcela: o manual sai primeiro (o número da parcela
-- é único no grupo) e o importado assume o lugar dele. O resto é igual à
-- versão da fatia 4.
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
-- 7b. "É pagamento da fatura"
-- A fatura em OFX traz o pagamento como entrada no cartão. Se ele não foi
-- lançado pelo "Pagar fatura" (primeira importação do histórico, por
-- exemplo), a revisão deixa dizer de que conta o dinheiro saiu: o importado
-- vira a perna de entrada de uma transferência e ganha a perna de saída na
-- conta escolhida. Assim ele quita a fatura mais antiga (FIFO no core) em vez
-- de virar crédito na fatura da data dele. A perna de saída é 'manual': quando
-- o extrato da conta corrente for importado, o "É o mesmo" casa com ela.
-- -----------------------------------------------------------------------------
create function public.mark_card_payment(
  p_imported_id uuid,
  p_from_account_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_imported public.transactions%rowtype;
  v_transfer_id uuid := gen_random_uuid();
begin
  -- RLS: lançamento de outra pessoa não aparece, e cai no erro abaixo.
  select * into v_imported from public.transactions where id = p_imported_id;
  if v_imported.id is null
    or v_imported.source <> 'import'
    or v_imported.status <> 'pending_review'
    or v_imported.amount_cents <= 0
    or v_imported.transfer_id is not null
    or v_imported.installment_group_id is not null
    or not exists (
      select 1 from public.accounts a
      where a.id = v_imported.account_id and a.kind = 'credit_card'
    ) then
    raise exception 'card_payment_mismatch' using errcode = 'invalid_parameter_value';
  end if;

  if p_from_account_id is null
    or p_from_account_id = v_imported.account_id
    or not exists (
      select 1 from public.accounts a
      where a.id = p_from_account_id and a.archived_at is null
    ) then
    raise exception 'transfer_account' using errcode = 'no_data_found';
  end if;

  insert into public.transactions (
    account_id, amount_cents, occurred_on, description, source, status, transfer_id
  )
  values (
    p_from_account_id, -v_imported.amount_cents, v_imported.occurred_on,
    v_imported.description, 'manual', 'confirmed', v_transfer_id
  );

  update public.transactions
  set transfer_id = v_transfer_id, category_id = null, status = 'confirmed'
  where id = p_imported_id;

  return v_transfer_id;
end;
$$;

revoke execute on function public.mark_card_payment(uuid, uuid) from public, anon;
grant execute on function public.mark_card_payment(uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Exportar meus dados: format_version 3. As colunas novas de contas e
-- lançamentos já entram pelo to_jsonb; a versão sobe porque a forma mudou.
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
    'format_version', 3,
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
    'alert_rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.alert_rules r), '[]'),
    'telegram_link', (select jsonb_build_object('chat_id', l.chat_id, 'linked_at', l.linked_at) from public.telegram_links l),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;
