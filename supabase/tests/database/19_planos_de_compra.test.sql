-- =============================================================================
-- Planos de compra (ADR 0042): a linha do plano, os depósitos, a meta ligada e
-- os ajustes do perfil, do jeito que o app chama (authenticated com aal2).
-- =============================================================================
begin;
select plan(32);

\set a_id '''c0000000-0000-4000-8000-000000000a19'''
\set b_id '''c0000000-0000-4000-8000-000000000b19'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a19","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a19","role":"authenticated","aal":"aal1"}'''
\set a_oauth '''{"sub":"c0000000-0000-4000-8000-000000000a19","role":"authenticated","aal":"aal2","client_id":"c0000000-0000-4000-8000-00000000c119"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000b19","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a19@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b19@exemplo.test');

-- B tem um plano com depósito (para os testes de isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.wishes (title, amount_cents) values ('barco', 900000) returning id as b_wish \gset
insert into public.purchase_plans (wish_id, kind) values (:'b_wish', 'generic');
insert into public.purchase_plan_deposits (wish_id, amount_cents) values (:'b_wish', 1000) returning id as b_deposit \gset
insert into public.wishes (title, amount_cents) values ('remo', 5000) returning id as b_free \gset
reset role;

-- -----------------------------------------------------------------------------
-- O plano
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.wishes (id, title, amount_cents)
values ('d0000000-0000-4000-8000-000000000191', 'moto', 1500000),
       ('d0000000-0000-4000-8000-000000000192', 'fone', 30000);

select lives_ok(
  $$insert into public.purchase_plans (wish_id, kind, price_source, target_month, details)
    values ('d0000000-0000-4000-8000-000000000191', 'motorcycle', 'fipe', '2027-07-01', '{"kmPerMonth": 600}')$$,
  'A transforma um desejo em plano'
);
select is(
  (select user_id::text || ' ' || priority || ' ' || trade_in_cents || ' ' || offers::text
   from public.purchase_plans where wish_id = 'd0000000-0000-4000-8000-000000000191'),
  'c0000000-0000-4000-8000-000000000a19 1 0 []',
  'com o dono e os padrões'
);
select is(
  (select price_as_of from public.purchase_plans where wish_id = 'd0000000-0000-4000-8000-000000000191'),
  (now() at time zone 'America/Belem')::date,
  'e o preço datado de hoje, em Belém'
);
select throws_ok(
  $$insert into public.purchase_plans (wish_id, kind) values ('d0000000-0000-4000-8000-000000000191', 'car')$$,
  '23505', null, 'um desejo tem um plano só'
);
select throws_ok(
  $$insert into public.purchase_plans (wish_id, kind) values ('d0000000-0000-4000-8000-000000000192', 'nave')$$,
  '23514', null, 'tipo desconhecido é recusado'
);
select throws_ok(
  $$insert into public.purchase_plans (wish_id, kind, target_month) values ('d0000000-0000-4000-8000-000000000192', 'generic', '2027-07-15')$$,
  '23514', null, 'o prazo é um mês: sempre o dia 1'
);
select throws_ok(
  $$insert into public.purchase_plans (wish_id, kind, details) values ('d0000000-0000-4000-8000-000000000192', 'generic', '[]')$$,
  '23514', null, 'detalhes precisam ser um objeto'
);
select throws_ok(
  $$insert into public.purchase_plans (wish_id, kind, details)
    values ('d0000000-0000-4000-8000-000000000192', 'generic',
      jsonb_build_object('x', (select string_agg(md5(i::text), '') from generate_series(1, 400) i)))$$,
  '23514', null, 'e têm tamanho máximo'
);
select throws_ok(
  format($$insert into public.purchase_plans (wish_id, kind) values (%L, 'generic')$$, :'b_free'),
  '23503', null, 'plano no desejo de B cai no FK composto'
);
select throws_ok(
  $$insert into public.purchase_plans (wish_id, kind, user_id) values ('d0000000-0000-4000-8000-000000000192', 'generic', gen_random_uuid())$$,
  '42501', null, 'o dono não entra no insert'
);
select throws_ok(
  $$update public.purchase_plans set user_id = gen_random_uuid()$$,
  '42501', null, 'nem muda depois'
);
select lives_ok(
  $$update public.purchase_plans set priority = 2, chosen_monthly_cents = 50000,
      last_snapshot = '{"on": "2026-12-24"}', last_notified_on = current_date
    where wish_id = 'd0000000-0000-4000-8000-000000000191'$$,
  'A muda a fila, o valor por mês e guarda o retrato'
);

-- -----------------------------------------------------------------------------
-- Depósitos
-- -----------------------------------------------------------------------------
select lives_ok(
  $$insert into public.purchase_plan_deposits (id, wish_id, amount_cents)
    values ('e0000000-0000-4000-8000-000000000191', 'd0000000-0000-4000-8000-000000000191', 20000)$$,
  'A separa um valor'
);
select throws_ok(
  $$insert into public.purchase_plan_deposits (id, wish_id, amount_cents)
    values ('e0000000-0000-4000-8000-000000000191', 'd0000000-0000-4000-8000-000000000191', 20000)$$,
  '23505', null, 'a mesma tentativa de novo não separa dobrado'
);
select lives_ok(
  $$insert into public.purchase_plan_deposits (wish_id, amount_cents) values ('d0000000-0000-4000-8000-000000000191', -5000)$$,
  'tirar do plano é um valor negativo'
);
select throws_ok(
  $$insert into public.purchase_plan_deposits (wish_id, amount_cents) values ('d0000000-0000-4000-8000-000000000191', 0)$$,
  '23514', null, 'zero é recusado'
);
select throws_ok(
  $$insert into public.purchase_plan_deposits (wish_id, amount_cents) values ('d0000000-0000-4000-8000-000000000192', 100)$$,
  '23503', null, 'desejo sem plano não recebe depósito'
);
select throws_ok(
  format($$insert into public.purchase_plan_deposits (wish_id, amount_cents) values (%L, 100)$$, :'b_wish'),
  '23503', null, 'nem o plano de B'
);
select throws_ok(
  $$update public.purchase_plan_deposits set amount_cents = 1$$,
  '42501', null, 'depósito não se edita: desfaz e faz outro'
);

-- -----------------------------------------------------------------------------
-- Meta ligada e perfil
-- -----------------------------------------------------------------------------
select lives_ok(
  $$insert into public.goals (name, wish_id) values ('Moto', 'd0000000-0000-4000-8000-000000000191')$$,
  'a meta do Fechamento pode ser a do plano'
);
select throws_ok(
  format($$insert into public.goals (name, wish_id) values ('Barco', %L)$$, :'b_wish'),
  '23503', null, 'mas não a do plano de B'
);
select lives_ok(
  $$update public.profiles set plan_reserve_months = 6, plan_income_cents = 300000, plan_spending_cents = null$$,
  'A guarda a reserva e a renda informadas'
);
select throws_ok(
  $$update public.profiles set plan_reserve_months = 0$$,
  '23514', null, 'reserva de zero mês é recusada'
);

-- -----------------------------------------------------------------------------
-- Isolamento
-- -----------------------------------------------------------------------------
select is((select count(*)::int from public.purchase_plans), 1, 'A só vê o próprio plano');
update public.purchase_plans set priority = 9 where wish_id = :'b_wish';
delete from public.purchase_plan_deposits where id = :'b_deposit';
reset role;
select is(
  (select p.priority || ' ' || d.amount_cents from public.purchase_plans p
   join public.purchase_plan_deposits d using (wish_id) where p.wish_id = :'b_wish'),
  '1 1000',
  'A não muda o plano nem apaga o depósito de B'
);

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from public.purchase_plans) + (select count(*)::int from public.purchase_plan_deposits),
  0, 'sem o 2FA (aal1), A não vê nada'
);
reset role;
select set_config('request.jwt.claims', :a_oauth, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from public.purchase_plans) + (select count(*)::int from public.purchase_plan_deposits),
  0, 'nem com o token de um cliente OAuth'
);
reset role;

-- -----------------------------------------------------------------------------
-- Exportação, retrato dos cartões e exclusão
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is(
  (select (e ->> 'format_version')::int >= 12
     and jsonb_array_length(e -> 'purchase_plans') = 1
     and jsonb_array_length(e -> 'purchase_plan_deposits') = 2
   from (select public.export_my_data() as e) x),
  true, 'a exportação traz os planos e os depósitos de A'
);
insert into public.accounts (name, kind, card_closing_day, card_due_day)
values ('Cartão A', 'credit_card', 25, 1) returning id as a_card \gset
select lives_ok(
  format($$select public.create_installment_purchase(%L, 'tv', '[{"occurred_on":"2026-12-15","amount_cents":-100},{"occurred_on":"2027-01-15","amount_cents":-100},{"occurred_on":"2027-02-15","amount_cents":-100}]')$$, :'a_card'),
  'A lança uma compra em 3x'
);
reset role;
set local role service_role;
select is(
  (select array_agg((e ->> 'installmentNumber') || '/' || (e ->> 'installmentCount') order by e ->> 'installmentNumber')
   from jsonb_array_elements(public.bot_card_snapshot(:a_id) -> 0 -> 'entries') e),
  array['1/3', '2/3', '3/3'],
  'o retrato dos cartões diz qual parcela é e quantas são'
);
reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
delete from public.wishes where id = 'd0000000-0000-4000-8000-000000000191';
select is(
  (select count(*)::int from public.purchase_plans) + (select count(*)::int from public.purchase_plan_deposits),
  0, 'apagar o desejo leva o plano e os depósitos'
);
select is(
  (select name || ' ' || coalesce(wish_id::text, 'sem plano') from public.goals),
  'Moto sem plano',
  'e a meta fica, sem plano'
);
reset role;

select * from finish();
rollback;
