-- =============================================================================
-- Fatia 15: contas que voltam (ADR 0027). A tabela das decisões, do jeito que o
-- app chama (authenticated com aal2), os vigias novos e o retrato.
-- =============================================================================
begin;
select plan(28);

\set a_id '''c0000000-0000-4000-8000-000000000a15'''
\set b_id '''c0000000-0000-4000-8000-000000000b15'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a15","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a15","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000b15","role":"authenticated","aal":"aal2"}'''
\set key_a '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set key_b '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set key_c '''cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a15@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b15@exemplo.test');

select is(
  (select jsonb_object_agg(monitor_key, persona || ' ' || cadence || ' ' || to_char(local_time, 'HH24:MI'))
   from public.alert_rules
   where user_id = :a_id and monitor_key in ('recurring_change', 'annual_bill', 'fee_spotted')),
  '{"recurring_change":"boto realtime 08:00","annual_bill":"formiga daily 09:00","fee_spotted":"morcego realtime 08:00"}'::jsonb,
  'conta nova ganha o Boto, a Formiga e o Morcego'
);

-- B tem um lançamento e uma decisão (para os testes de isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'b_acc', -126000, '2026-01-14', 'IPVA da B') returning id as b_tx \gset
insert into public.recurring_series (series_key, cadence, status)
values (:key_a, 'monthly', 'ignored') returning id as b_series \gset
reset role;

-- -----------------------------------------------------------------------------
-- A tabela, pelo app
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta A', 'checking') returning id as a_acc \gset
insert into public.accounts (name, kind, card_closing_day, card_due_day)
values ('Cartão A', 'credit_card', 3, 10) returning id as a_card \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'a_acc', -126000, '2026-01-14', 'DETRAN PA IPVA') returning id as a_tx \gset

select lives_ok(
  $$insert into public.recurring_series (series_key, cadence, status)
    values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'monthly', 'confirmed')$$,
  'A marca uma série mensal como conta fixa (a mesma chave de B não conflita)'
);
select lives_ok(
  format($$insert into public.recurring_series (series_key, cadence, status, anchor_on, amount_cents, transaction_id)
    values (%L, 'yearly', 'confirmed', '2026-01-14', 126000, %L)$$, :key_b, :'a_tx'),
  'A confirma uma conta do ano com a âncora'
);
select throws_ok(
  $$insert into public.recurring_series (series_key, cadence, status)
    values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'monthly', 'ignored')$$,
  '23505', null, 'a mesma série não entra duas vezes'
);
select throws_ok(
  $$insert into public.recurring_series (series_key, cadence, status) values ('netflix', 'monthly', 'ignored')$$,
  '23514', null, 'a chave em texto é recusada: só o hash'
);
select throws_ok(
  format($$insert into public.recurring_series (series_key, cadence, status) values (%L, 'yearly', 'confirmed')$$, :key_c),
  '23514', null, 'conta do ano confirmada precisa da âncora'
);
select throws_ok(
  format($$insert into public.recurring_series (series_key, cadence, status, anchor_on, amount_cents)
    values (%L, 'monthly', 'confirmed', '2026-01-01', 100)$$, :key_c),
  '23514', null, 'série mensal não tem âncora'
);
select throws_ok(
  format($$insert into public.recurring_series (series_key, cadence, status) values (%L, 'weekly', 'ignored')$$, :key_c),
  '23514', null, 'cadência fora da lista é recusada'
);
select throws_ok(
  format($$insert into public.recurring_series (series_key, cadence, status) values (%L, 'monthly', 'paused')$$, :key_c),
  '23514', null, 'status fora da lista é recusado'
);
select throws_ok(
  format($$insert into public.recurring_series (series_key, cadence, status, anchor_on, amount_cents, transaction_id)
    values (%L, 'yearly', 'confirmed', '2026-01-14', 126000, %L)$$, :key_c, :'b_tx'),
  '23503', null, 'âncora no lançamento de outra pessoa cai no FK composto'
);
select throws_ok(
  format($$insert into public.recurring_series (user_id, series_key, cadence, status) values (%L, %L, 'monthly', 'ignored')$$, :b_id, :key_c),
  '42501', null, 'o dono não entra no insert'
);
select throws_ok(
  format($$update public.recurring_series set series_key = %L$$, :key_c),
  '42501', null, 'a chave não muda depois de gravada'
);
select lives_ok(
  $$update public.recurring_series set status = 'ignored' where cadence = 'monthly'$$,
  'A muda de ideia (conta fixa → ignorar)'
);

select is((select count(*)::int from public.recurring_series), 2, 'A só vê as próprias decisões');
update public.recurring_series set status = 'confirmed' where id = :'b_series';
delete from public.recurring_series where id = :'b_series';
reset role;
select is(
  (select status from public.recurring_series where id = :'b_series'),
  'ignored',
  'A não muda nem apaga a decisão de B'
);

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select is((select count(*)::int from public.recurring_series), 0, 'sem o 2FA (aal1), A não vê nada');
select throws_ok(
  format($$insert into public.recurring_series (series_key, cadence, status) values (%L, 'monthly', 'ignored')$$, :key_c),
  '42501', null, 'nem grava'
);
reset role;

set local role anon;
select throws_ok($$select * from public.recurring_series$$, '42501', null, 'o anônimo não lê a tabela');
reset role;

-- -----------------------------------------------------------------------------
-- O retrato dos vigias
-- -----------------------------------------------------------------------------
select public.monitor_snapshot(:a_id, '2026-08-01', '2027-01-01') as snap \gset
select is(
  :'snap'::jsonb -> 'cardAccountIds',
  jsonb_build_array(:'a_card'),
  'o retrato traz só os cartões de A'
);
select is(jsonb_array_length(:'snap'::jsonb -> 'recurringSeries'), 2, 'e só as decisões de A');
select ok(
  (:'snap'::jsonb -> 'recurringSeries') @> jsonb_build_array(jsonb_build_object(
    'seriesKey', :key_b, 'cadence', 'yearly', 'status', 'confirmed',
    'anchorOn', '2026-01-14', 'amountCents', 126000, 'transactionId', :'a_tx')),
  'com a âncora da conta do ano'
);
select ok(:'snap'::text not like '%IPVA%', 'sem a descrição fora da janela');

-- Apagar o lançamento da âncora não apaga a decisão: só some o nome.
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
delete from public.transactions where id = :'a_tx';
select is(
  (select transaction_id from public.recurring_series where cadence = 'yearly'),
  null,
  'o lançamento apagado vira null na âncora'
);
select is(
  (select anchor_on::text from public.recurring_series where cadence = 'yearly'),
  '2026-01-14',
  'e a âncora continua'
);

-- A exportação (LGPD) traz as decisões da pessoa, e só as dela.
select is((public.export_my_data() ->> 'format_version')::int >= 9, true, 'exportação na versão 9 ou depois');
select is(
  (select array_agg(e ->> 'cadence' order by e ->> 'cadence')
   from jsonb_array_elements(public.export_my_data() -> 'recurring_series') e),
  array['monthly', 'yearly'],
  'com as decisões de A, sem a de B'
);
select lives_ok(
  $$delete from public.recurring_series where cadence = 'monthly'$$,
  'A desfaz a decisão apagando'
);
select is((select count(*)::int from public.recurring_series), 1, 'e ela some');
reset role;

select * from finish();
rollback;
