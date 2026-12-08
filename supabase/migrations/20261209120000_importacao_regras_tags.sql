-- =============================================================================
-- Fatia 4: importação de extrato, fila de revisão, regras que aprendem e tags
-- (ADR 0014).
--
-- O arquivo é lido no aparelho; aqui chegam só as linhas (data, valor,
-- descrição e hash). Toda função é security invoker: roda como a pessoa, com a
-- RLS e a exigência de aal2 valendo em cada tabela que ela toca.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Importações
-- Uma linha por importação que trouxe ao menos um lançamento novo. Serve para
-- o histórico e para desfazer (apagar a importação apaga os lançamentos dela).
-- Sem nome de arquivo: ele costuma trazer agência e conta.
-- account_id sem cascade de propósito: com cascade, apagar a conta apagaria os
-- lançamentos importados por tabela, furando "conta com lançamento não sai".
-- -----------------------------------------------------------------------------
create table public.imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  format text not null check (format in ('ofx', 'csv_inter', 'csv_itau', 'csv')),
  first_date date not null check (first_date >= date '2000-01-01'),
  last_date date not null,
  rows_total integer not null check (rows_total between 1 and 5000),
  rows_inserted integer not null check (rows_inserted between 1 and rows_total),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  check (last_date >= first_date),
  foreign key (account_id, user_id) references public.accounts (id, user_id)
);

create index imports_user_created_idx on public.imports (user_id, created_at desc);
create index imports_account_idx on public.imports (account_id, user_id);

-- Deferrable: a função de importação insere os lançamentos antes do registro da
-- importação (só cria o registro se algo entrou). A checagem fica para o fim
-- da transação; o cascade do delete continua imediato.
alter table public.transactions
  add column import_id uuid,
  add constraint transactions_import_fkey foreign key (import_id, user_id)
    references public.imports (id, user_id) on delete cascade
    deferrable initially deferred;

create index transactions_import_idx on public.transactions (import_id, user_id)
  where import_id is not null;

-- Descrição como veio do banco, guardada na importação e nunca alterada (não
-- há grant de update). A pessoa pode reescrever `description`; as regras
-- continuam aprendendo pelo texto que volta na próxima importação.
alter table public.transactions
  add column bank_description text
    check (bank_description is null or char_length(btrim(bank_description)) between 1 and 200);

-- -----------------------------------------------------------------------------
-- 2. Regras de categoria que aprendem
-- pattern é a chave normalizada do core (ruleKeyOf): minúsculas, sem acento.
-- -----------------------------------------------------------------------------
create table public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern text not null
    check (char_length(pattern) between 2 and 60 and pattern = btrim(pattern) and pattern = lower(pattern)),
  category_id uuid not null,
  hits integer not null default 1 check (hits between 1 and 1000000),
  source text not null default 'learned' check (source in ('learned', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, pattern),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete cascade
);

create index category_rules_category_idx on public.category_rules (category_id, user_id);

-- -----------------------------------------------------------------------------
-- 3. Tags
-- -----------------------------------------------------------------------------
create table public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30 and name = btrim(name)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create unique index tags_user_name_key on public.tags (user_id, lower(name));

create table public.transaction_tags (
  transaction_id uuid not null,
  tag_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (transaction_id, tag_id),
  foreign key (transaction_id, user_id) references public.transactions (id, user_id) on delete cascade,
  foreign key (tag_id, user_id) references public.tags (id, user_id) on delete cascade
);

create index transaction_tags_tag_idx on public.transaction_tags (tag_id, user_id);
create index transaction_tags_user_idx on public.transaction_tags (user_id);

-- -----------------------------------------------------------------------------
-- 4. RLS e GRANTs (mesmo padrão da migration de lançamentos)
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['imports', 'category_rules', 'tags', 'transaction_tags'] loop
    execute format('alter table public.%I enable row level security', t);

    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      t || ': dono lê', t
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      t || ': dono cria', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t || ': dono altera', t
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      t || ': dono apaga', t
    );
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((select auth.jwt() ->> %L) = %L) with check ((select auth.jwt() ->> %L) = %L)',
      t || ': exige aal2', t, 'aal', 'aal2', 'aal', 'aal2'
    );

    execute format('grant select, delete on public.%I to authenticated', t);
  end loop;

  foreach t in array array['category_rules', 'tags'] loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_set_updated_at', t
    );
  end loop;
end;
$$;

-- imports: só a função de importação cria (o id vem da função, que roda como a
-- pessoa e por isso precisa do grant). Ninguém altera.
grant insert (id, account_id, format, first_date, last_date, rows_total, rows_inserted)
  on public.imports to authenticated;

grant insert (import_id, bank_description) on public.transactions to authenticated;

-- Regras: a tela troca a categoria; a função de aprender também soma o uso.
grant insert (pattern, category_id) on public.category_rules to authenticated;
grant update (category_id, hits) on public.category_rules to authenticated;

grant insert (name) on public.tags to authenticated;
grant update (name) on public.tags to authenticated;

grant insert (transaction_id, tag_id) on public.transaction_tags to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Importar
-- p_rows: [{occurred_on, amount_cents, description, import_hash, category_id}].
-- Lançamento já importado (mesmo hash) é ignorado em silêncio: reimportar o
-- mesmo extrato não duplica nada (ADR 0007). Os `check` da tabela conferem
-- cada linha de novo; uma linha ruim desfaz a importação inteira.
-- Fatura de cartão fica para a fatia 5 (sinal invertido, parcelas).
-- -----------------------------------------------------------------------------
create function public.import_transactions(p_account_id uuid, p_format text, p_rows jsonb)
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
  if v_kind = 'credit_card' then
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

revoke execute on function public.import_transactions(uuid, text, jsonb) from public, anon;
grant execute on function public.import_transactions(uuid, text, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Aprender regras
-- p_rules: [{pattern, category_id}]. Mesmo padrão com a mesma categoria soma
-- um uso; com outra categoria, a correção vence e o uso recomeça em 1.
-- -----------------------------------------------------------------------------
create function public.learn_category_rules(p_rules jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if jsonb_typeof(p_rules) is distinct from 'array' or jsonb_array_length(p_rules) > 5000 then
    raise exception 'rule_rows' using errcode = 'invalid_parameter_value';
  end if;

  -- Um padrão por vez: o upsert não pode mexer na mesma linha duas vezes.
  -- O mesmo padrão repetido no lote: vale o último (a escolha mais recente).
  insert into public.category_rules (pattern, category_id)
  select distinct on (r.pattern) r.pattern, r.category_id
  from rows from (jsonb_to_recordset(p_rules) as (pattern text, category_id uuid))
    with ordinality as r(pattern, category_id, ord)
  where r.pattern is not null and r.category_id is not null
  order by r.pattern, r.ord desc
  on conflict (user_id, pattern) do update
    set category_id = excluded.category_id,
        hits = case
          when public.category_rules.category_id = excluded.category_id
            then least(public.category_rules.hits + 1, 1000000)
          else 1
        end;
end;
$$;

revoke execute on function public.learn_category_rules(jsonb) from public, anon;
grant execute on function public.learn_category_rules(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Confirmar a revisão
-- p_items: [{id, category_id, pattern}]. Confirma só o que ainda está
-- pendente e aprende a regra de quem tem padrão e categoria, tudo junto.
-- Devolve quantos foram confirmados.
-- -----------------------------------------------------------------------------
create function public.confirm_review(p_items jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_confirmed integer;
  v_rules jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 5000 then
    raise exception 'review_rows' using errcode = 'invalid_parameter_value';
  end if;

  -- Aprende só com o que esta chamada confirmou: item já revisado (ou de
  -- outra pessoa, que a RLS esconde) não ensina nada.
  with items as (
    select distinct on (i.id) i.id, i.category_id, i.pattern
    from jsonb_to_recordset(p_items) as i(id uuid, category_id uuid, pattern text)
    order by i.id
  ),
  confirmed as (
    update public.transactions t
    set category_id = items.category_id, status = 'confirmed'
    from items
    where t.id = items.id and t.status = 'pending_review'
    returning t.id
  )
  select
    count(*)::integer,
    coalesce(
      jsonb_agg(jsonb_build_object('pattern', items.pattern, 'category_id', items.category_id))
        filter (where items.pattern is not null and items.category_id is not null),
      '[]'::jsonb
    )
  into v_confirmed, v_rules
  from confirmed join items on items.id = confirmed.id;

  perform public.learn_category_rules(v_rules);

  return v_confirmed;
end;
$$;

revoke execute on function public.confirm_review(jsonb) from public, anon;
grant execute on function public.confirm_review(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. "É o mesmo": o importado fica (o extrato do banco é a verdade, e o hash
-- dele protege a próxima importação), herda tags do manual, e o manual sai.
-- Só vale para o par que o core aponta: mesma conta e valor, com o importado
-- ainda na fila de revisão.
-- Categoria: a escolhida na tela (p_category_id) ou, sem ela, a do manual. A
-- sugestão das regras sozinha não confirma nada: sem categoria escolhida, o
-- importado continua na fila. Devolve se o importado foi confirmado.
-- -----------------------------------------------------------------------------
create function public.merge_manual_duplicate(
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

  v_category := coalesce(p_category_id, v_manual.category_id);

  insert into public.transaction_tags (transaction_id, tag_id)
  select p_imported_id, tt.tag_id from public.transaction_tags tt where tt.transaction_id = p_manual_id
  on conflict do nothing;

  if v_category is not null then
    update public.transactions
    set category_id = v_category, status = 'confirmed'
    where id = p_imported_id;
  end if;

  delete from public.transactions where id = p_manual_id;
  return v_category is not null;
end;
$$;

revoke execute on function public.merge_manual_duplicate(uuid, uuid, uuid) from public, anon;
grant execute on function public.merge_manual_duplicate(uuid, uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Tags de um lançamento: troca a lista inteira de uma vez (até 10).
-- -----------------------------------------------------------------------------
create function public.set_transaction_tags(p_transaction_id uuid, p_tag_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if coalesce(cardinality(p_tag_ids), 0) > 10 then
    raise exception 'too_many_tags' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.transactions where id = p_transaction_id) then
    raise exception 'not_found' using errcode = 'no_data_found';
  end if;

  delete from public.transaction_tags
  where transaction_id = p_transaction_id
    and tag_id <> all (coalesce(p_tag_ids, '{}'));

  insert into public.transaction_tags (transaction_id, tag_id)
  select p_transaction_id, tag_id from unnest(coalesce(p_tag_ids, '{}')) as tag_id
  on conflict do nothing;
end;
$$;

revoke execute on function public.set_transaction_tags(uuid, uuid[]) from public, anon;
grant execute on function public.set_transaction_tags(uuid, uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- 10. Exportar meus dados: entram importações, regras e tags (a política
-- promete tudo). format_version 2. Os grants da função continuam valendo.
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
    'format_version', 2,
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
