-- QA do APK: exportar leva tudo da pessoa e nada de outra; excluir a conta não deixa nada. Dados inventados.
begin;
select plan(8);
\set a_id '''c0000000-0000-4000-8000-000000000a40'''
\set b_id '''c0000000-0000-4000-8000-000000000b40'''
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'qa-a40@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'qa-b40@exemplo.test');

-- Uma linha em cada tabela, para as duas pessoas, com a marca de cada uma no texto.
create function pg_temp.enche(p_user uuid, p_marca text) returns void language plpgsql as $$
declare v_acc uuid; v_imp uuid; v_cat uuid; v_tx uuid; v_tx2 uuid; v_tag uuid; v_wish uuid; v_goal uuid; v_bill uuid; v_rule uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  insert into public.accounts (user_id, name, kind) values (p_user, p_marca || ' conta', 'checking') returning id into v_acc;
  insert into public.imports (user_id, account_id, format, first_date, last_date, rows_total, rows_inserted)
    values (p_user, v_acc, 'csv_inter', '2026-12-01', '2026-12-02', 1, 1) returning id into v_imp;
  insert into public.categories (user_id, name, kind) values (p_user, p_marca || ' cat', 'expense') returning id into v_cat;
  insert into public.transactions (user_id, account_id, category_id, amount_cents, occurred_on, description)
    values (p_user, v_acc, v_cat, -5000, '2026-12-01', p_marca || ' gasto') returning id into v_tx;
  insert into public.transactions (user_id, account_id, amount_cents, occurred_on, description)
    values (p_user, v_acc, 2000, '2026-12-03', p_marca || ' volta') returning id into v_tx2;
  insert into public.category_rules (user_id, pattern, category_id) values (p_user, lower(p_marca) || ' regra', v_cat);
  insert into public.tags (user_id, name) values (p_user, p_marca || ' tag') returning id into v_tag;
  insert into public.transaction_tags (user_id, transaction_id, tag_id) values (p_user, v_tx, v_tag);
  insert into public.budgets (user_id, category_id, month, planned_cents) values (p_user, v_cat, '2026-12-01', 10000);
  insert into public.wishes (user_id, title, amount_cents) values (p_user, p_marca || ' desejo', 90000) returning id into v_wish;
  insert into public.purchase_plans (user_id, wish_id, kind) values (p_user, v_wish, 'generic');
  insert into public.purchase_plan_deposits (user_id, wish_id, amount_cents) values (p_user, v_wish, 1000);
  insert into public.goals (user_id, name, target_cents) values (p_user, p_marca || ' meta', 50000) returning id into v_goal;
  insert into public.goal_allocations (user_id, goal_id, month, amount_cents) values (p_user, v_goal, '2026-12-01', 100);
  insert into public.bills (user_id, name, amount_cents, cadence, first_due_on)
    values (p_user, p_marca || ' aluguel', 90000, 'monthly', '2026-12-05') returning id into v_bill;
  insert into public.bill_payments (user_id, bill_id, due_on, status) values (p_user, v_bill, '2026-12-05', 'paid');
  insert into public.consents (user_id, kind, policy_version, granted) values (p_user, 'privacy_policy', '2026-12-01', true);
  perform public.regenerate_recovery_codes();
end $$;
select pg_temp.enche(:a_id, 'AAA') \gset
select pg_temp.enche(:b_id, 'BBB') \gset
insert into public.telegram_links (user_id, chat_id, linked_at) values (:a_id, 40404040, now());

select set_config('request.jwt.claims', json_build_object('sub', :a_id::text, 'role', 'authenticated', 'aal', 'aal1')::text, true) \gset
set local role authenticated;
select throws_ok('select public.export_my_data()', '42501', null, 'só com a senha, sem o 2FA, não exporta');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', :a_id::text, 'role', 'authenticated', 'aal', 'aal2')::text, true) \gset
set local role authenticated;
create temp table saida as select public.export_my_data() as j;
select ok((select j::text !~ 'BBB |bbb ' from saida), 'nada de outra pessoa no arquivo');
select is((select string_agg(k, ',' order by k) from saida, unnest(array['accounts','imports','categories','transactions','category_rules','tags','transaction_tags','budgets','wishes','purchase_plans','purchase_plan_deposits','goals','goal_allocations','bills','bill_payments','consents','alert_rules','security_events']) k where jsonb_array_length(j->k) = 0), null, 'nenhuma lista vazia');
select is((select jsonb_array_length(j->'transactions') from saida), 2, 'os dois lançamentos');
select ok((select j::text !~ '(code_hash|\$2[aby]\$)' from saida), 'nem o resumo dos códigos de recuperação sai');
reset role;

delete from auth.users where id = :a_id;
create function pg_temp.sobra(p_user uuid) returns text language plpgsql as $$
declare t record; n bigint; v text := '';
begin
  for t in select c.table_schema s, c.table_name r, c.column_name k from information_schema.columns c join information_schema.tables b using (table_schema, table_name)
    where b.table_type = 'BASE TABLE' and c.table_schema in ('public','private') and c.data_type = 'uuid' and (c.column_name = 'user_id' or (c.table_name = 'profiles' and c.column_name = 'id')) loop
    execute format('select count(*) from %I.%I where %I = $1', t.s, t.r, t.k) into n using p_user;
    if n > 0 then v := v || t.r || ':' || n || ' '; end if;
  end loop;
  return v;
end $$;
select is(pg_temp.sobra(:a_id), '', 'excluída: nenhuma linha dela em tabela nenhuma');
select isnt(pg_temp.sobra(:b_id), '', 'a outra pessoa segue lá');
select is((select count(*)::int from public.transactions where user_id = :b_id), 2, 'com os lançamentos dela');
select * from finish();
rollback;
