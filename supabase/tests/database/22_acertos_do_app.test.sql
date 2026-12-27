-- =============================================================================
-- Acertos do QA do app (ADR 0051): conta paga que segue paga ao juntar com o
-- extrato, conta a pagar, saldo do Telegram, fatura de cartão em CSV e
-- exportação. A parte da fatura automática do Inter só existe na instância pessoal.
-- Todos os dados são inventados.
-- =============================================================================
begin;
select plan(13);

\set a_id '''c0000000-0000-4000-8000-000000000a22'''
\set b_id '''c0000000-0000-4000-8000-000000000b22'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a22","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a22","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000b22","role":"authenticated","aal":"aal2"}'''
\set card '''c0000000-0000-4000-8000-0000000c4d22'''
\set imp '''c0000000-0000-4000-8000-0000000149d2'''

insert into auth.users (instance_id, id, aud, role, email)
values ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'a22@exemplo.test'),
       ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'b22@exemplo.test');
insert into public.accounts (id, user_id, name, kind, card_closing_day, card_due_day)
values (:card, :a_id, 'Cartão', 'credit_card', 28, 5);
insert into public.imports (id, user_id, account_id, format, first_date, last_date, rows_total, rows_inserted)
values (:imp, :a_id, :card, 'csv_inter', '2026-01-01', '2026-11-30', 1, 1);
select id as cat from public.categories where user_id = :a_id and name = 'Mercado' \gset

-- -----------------------------------------------------------------------------
-- 1. "É o mesmo" leva junto a conta paga e a conta do ano
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Banco', 'checking') returning id as bank \gset
insert into public.bills (name, amount_cents, cadence, first_due_on)
values ('Luz', 14200, 'monthly', '2026-12-10') returning id as bill \gset
insert into public.transactions (account_id, category_id, amount_cents, occurred_on, description)
values (:'bank', :'cat', -14200, '2026-12-10', 'Luz') returning id as manual \gset
insert into public.bill_payments (bill_id, due_on, status, transaction_id)
values (:'bill', '2026-12-10', 'paid', :'manual');
insert into public.recurring_series (series_key, cadence, status, anchor_on, amount_cents, transaction_id)
values (repeat('a', 64), 'yearly', 'confirmed', '2026-12-10', 14200, :'manual');
select new_import_id from public.import_transactions(:'bank', 'ofx',
  '[{"occurred_on":"2026-12-11","amount_cents":-14200,"description":"COMPANHIA DE LUZ","import_hash":"hash-luz-000000000001","category_id":null}]'::jsonb) \gset
select id as imported from public.transactions where import_hash = 'hash-luz-000000000001' \gset
select ok(public.merge_manual_duplicate(:'imported', :'manual', null), 'junta com o do extrato');
select is((select transaction_id from public.bill_payments where bill_id = :'bill'), :'imported'::uuid,
  'a conta continua paga, ligada ao do extrato');
select is((select transaction_id from public.recurring_series where series_key = repeat('a', 64)), :'imported'::uuid,
  'a conta do ano também');
select is((select count(*)::int from public.transactions where account_id = :'bank'), 1, 'sobrou um lançamento');

-- -----------------------------------------------------------------------------
-- 7. Contas a pagar: a marca "em aberto" e as cobranças recusadas.
select lives_ok(format('insert into public.bill_payments (bill_id, due_on, status) values (%L, %L, %L)', :'bill', '2027-01-10', 'open'),
  '"voltou para em aberto" fica guardado');
select lives_ok(format('update public.bills set other_series = array[%L] where id = %L', repeat('b', 64), :'bill'), 'a cobrança recusada também');
select throws_ok(format('update public.bills set other_series = array[%L] where id = %L', 'OPERADORA', :'bill'), '23514', null, 'só em hash, nunca o nome');

-- -----------------------------------------------------------------------------
-- 4 a 6. Saldo do Telegram, CSV de cartão e exportação
-- -----------------------------------------------------------------------------
insert into public.accounts (name, kind) values ('Outra', 'checking') returning id as other \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'other', 5000, (now() at time zone 'America/Belem')::date, 'Hoje'),
       (:'other', 7000, (now() at time zone 'America/Belem')::date + 1, 'Amanhã');
select is(
  (select inserted_count from public.import_transactions(:card, 'csv',
    '[{"occurred_on":"2026-12-01","amount_cents":-1500,"description":"LOJA","import_hash":"hash-csv-cartao-000001","category_id":null}]'::jsonb)),
  1, 'fatura em CSV entra no cartão');
select throws_ok(
  format('select * from public.import_transactions(%L, %L, %L::jsonb)', :card, 'csv_inter',
    '[{"occurred_on":"2026-12-01","amount_cents":-1500,"description":"LOJA","import_hash":"hash-csv-cartao-000002","category_id":null}]'),
  '0A000', null, 'extrato da conta do Inter continua fora do cartão');
select is((public.export_my_data() ->> 'format_version')::int, 14, 'a exportação está no formato 14');
reset role;
select is(
  (select array_agg((e ->> 'amountCents')::int) from jsonb_array_elements(public.bot_balance_rows(:a_id)) e
    where e ->> 'accountId' = :'other'),
  array[5000], 'o saldo do Telegram para em hoje');
select is(jsonb_array_length(public.bot_balance_rows(:b_id)), 0, 'e é só da própria pessoa');
select ok(not has_function_privilege('authenticated', 'public.bot_balance_rows(uuid)', 'execute'), 'que só o servidor pede');

select * from finish();
rollback;
