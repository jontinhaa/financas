-- =============================================================================
-- Fatia 16: fechamento do mês e cobrar com Pix (ADR 0028). A chave Pix no
-- perfil, as metas, os tetos num toque e o foco do mês, do jeito que o app
-- chama (authenticated com aal2), mais o retrato e a gravação dos vigias.
-- =============================================================================
begin;
select plan(46);

\set a_id '''c0000000-0000-4000-8000-000000000a16'''
\set b_id '''c0000000-0000-4000-8000-000000000b16'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a16","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a16","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000b16","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a16@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b16@exemplo.test');

select id as a_food from public.categories where user_id = :a_id and name = 'Alimentação' \gset
select id as a_fun from public.categories where user_id = :a_id and name = 'Lazer' \gset
select id as a_salary from public.categories where user_id = :a_id and name = 'Salário' \gset
select id as b_food from public.categories where user_id = :b_id and name = 'Alimentação' \gset

-- B tem uma meta (para os testes de isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.goals (name) values ('Viagem da B') returning id as b_goal \gset
reset role;

-- -----------------------------------------------------------------------------
-- Chave Pix no perfil
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select lives_ok(
  $$update public.profiles set pix_key = 'fulano@exemplo.com', pix_name = 'Fulano de Tal', pix_city = 'Belem'$$,
  'A grava a chave Pix, o nome e a cidade'
);
select throws_ok(
  $$update public.profiles set pix_city = null$$,
  '23514', null, 'chave sem cidade é recusada (tudo ou nada)'
);
select throws_ok(
  $$update public.profiles set pix_name = 'José Ação'$$,
  '23514', null, 'nome com acento é recusado: o core normaliza antes'
);
select throws_ok(
  $$update public.profiles set pix_name = 'Um nome comprido demais para o Pix'$$,
  '23514', null, 'nome acima de 25 caracteres é recusado'
);
select throws_ok(
  $$update public.profiles set user_id = gen_random_uuid()$$,
  '42501', null, 'o dono do perfil não muda'
);
select is(
  (select count(*)::int from public.security_events where event = 'pix_key_changed'),
  1,
  'trocar a chave fica registrado'
);
select is(
  (select count(*)::int from public.security_events where metadata::text like '%exemplo%'),
  0,
  'sem o valor da chave no registro'
);
reset role;

select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from public.profiles where pix_key is not null),
  0,
  'B não vê a chave de A'
);
update public.profiles set pix_key = 'b@exemplo.com', pix_name = 'B', pix_city = 'Belem'
where user_id = :a_id;
reset role;
select is(
  (select pix_key from public.profiles where user_id = :a_id),
  'fulano@exemplo.com',
  'nem troca a chave de A'
);

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
update public.profiles set pix_key = 'outra@exemplo.com';
reset role;
select is(
  (select pix_key from public.profiles where user_id = :a_id),
  'fulano@exemplo.com',
  'sem o 2FA (aal1), A não troca a chave'
);

-- -----------------------------------------------------------------------------
-- Metas e a sobra do mês
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.goals (name, target_cents) values ('Reserva', 1000000) returning id as a_goal \gset
insert into public.goals (name) values ('Viagem') returning id as a_goal2 \gset

select lives_ok(
  format($$select public.set_month_goal(%L, '2026-12-01', 60000)$$, :'a_goal'),
  'A anota a sobra de novembro na Reserva'
);
select lives_ok(
  format($$select public.set_month_goal(%L, '2026-12-01', 45000)$$, :'a_goal2'),
  'tocar de novo troca a meta e o valor'
);
select is(
  (select goal_id::text || ' ' || amount_cents::text from public.goal_allocations),
  :'a_goal2' || ' 45000',
  'e continua uma decisão só no mês, sem somar'
);
select throws_ok(
  format($$select public.set_month_goal(%L, '2026-12-01', 1000)$$, :'b_goal'),
  'P0002', null, 'a meta de B não recebe a sobra de A'
);
select throws_ok(
  format($$select public.set_month_goal(%L, '2026-12-15', 1000)$$, :'a_goal'),
  '22023', null, 'o mês é sempre o dia 1'
);
select throws_ok(
  format($$select public.set_month_goal(%L, '2026-12-01', 0)$$, :'a_goal'),
  '22023', null, 'valor zero é recusado'
);
update public.goals set archived_at = now() where id = :'a_goal';
select throws_ok(
  format($$select public.set_month_goal(%L, '2027-01-01', 1000)$$, :'a_goal'),
  'P0002', null, 'meta arquivada não recebe sobra'
);
select throws_ok(
  $$insert into public.goals (name) values ('   ')$$,
  '23514', null, 'meta sem nome é recusada'
);
select is((select count(*)::int from public.goals), 2, 'A só vê as próprias metas');
delete from public.goals where id = :'b_goal';
reset role;
select is((select count(*)::int from public.goals where id = :'b_goal'), 1, 'e não apaga a de B');

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select is((select count(*)::int from public.goals), 0, 'sem o 2FA (aal1), A não vê as metas');
select throws_ok(
  format($$select public.set_month_goal(%L, '2026-12-01', 1000)$$, :'a_goal2'),
  '42501', null, 'nem anota a sobra'
);
reset role;

set local role anon;
select throws_ok($$select * from public.goals$$, '42501', null, 'o anônimo não lê as metas');
select throws_ok($$select * from public.goal_allocations$$, '42501', null, 'nem as sobras');
reset role;

-- -----------------------------------------------------------------------------
-- Tetos num toque: tudo ou nada
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is(
  public.set_budgets('2026-12-01', jsonb_build_array(
    jsonb_build_object('categoryId', :'a_food', 'plannedCents', 23000),
    jsonb_build_object('categoryId', :'a_fun', 'plannedCents', 40000))),
  2,
  'A ajusta dois tetos de uma vez'
);
select throws_ok(
  format($$select public.set_budgets('2026-12-01', jsonb_build_array(
    jsonb_build_object('categoryId', %L, 'plannedCents', 99000),
    jsonb_build_object('categoryId', %L, 'plannedCents', 1000)))$$, :'a_food', :'b_food'),
  'P0002', null, 'com uma categoria de B no lote, nada é gravado'
);
select is(
  (select planned_cents from public.budgets where category_id = :'a_food' and month = '2026-12-01'),
  23000::bigint,
  'e o teto de A continua o de antes'
);
select throws_ok(
  $$select public.set_budgets('2026-12-01', '[]'::jsonb)$$,
  '22023', null, 'lote vazio é recusado'
);

-- -----------------------------------------------------------------------------
-- Foco do mês
-- -----------------------------------------------------------------------------
select public.set_month_focus('2026-12-01', :'a_food', 4) as a_focus \gset
select is(
  (select filter from public.alert_rules where id = :'a_focus'),
  jsonb_build_object('type', 'focus', 'month', '2026-12', 'categoryId', :'a_food', 'maxCount', 4),
  'A combina o foco de dezembro'
);
select is(
  (select kind || ' ' || cadence || ' ' || persona from public.alert_rules where id = :'a_focus'),
  'custom realtime pirarucu',
  'como regra própria do Pirarucu'
);
select is(
  public.set_month_focus('2026-12-01', :'a_fun', 2),
  :'a_focus'::uuid,
  'mudar o foco do mês reaproveita a mesma regra'
);
select throws_ok(
  format($$select public.set_month_focus('2026-12-01', %L, 2)$$, :'a_salary'),
  'P0002', null, 'foco só em categoria de gasto'
);
select throws_ok(
  format($$select public.set_month_focus('2026-12-01', %L, 2)$$, :'b_food'),
  'P0002', null, 'nem em categoria de B'
);
select throws_ok(
  format($$select public.set_month_focus('2026-12-01', %L, 40)$$, :'a_food'),
  '22023', null, 'limite acima de 31 é recusado'
);
select throws_ok(
  format($$insert into public.alert_rules (cadence, filter) values ('realtime',
    jsonb_build_object('type', 'focus', 'month', '2026-12', 'categoryId', %L, 'maxCount', 3))$$, :'a_food'),
  '23505', null, 'um foco por mês, mesmo gravando direto'
);
select throws_ok(
  $$insert into public.alert_rules (cadence, filter) values ('realtime',
    '{"type":"focus","month":"2027-01","categoryId":"x","maxCount":3,"extra":1}')$$,
  '23514', null, 'filtro de foco fora do formato é recusado'
);
select throws_ok(
  format($$insert into public.alert_rules (cadence, filter) values ('realtime',
    jsonb_build_object('type', 'focus', 'month', '2027-02', 'categoryId', %L))$$, :'a_food'),
  '23514', null, 'e o foco sem limite também'
);
reset role;

-- -----------------------------------------------------------------------------
-- Os vigias leem o foco e gravam o aviso dele
-- -----------------------------------------------------------------------------
select public.monitor_snapshot(:a_id, '2026-10-01', '2027-01-01') as snap \gset
select is(
  :'snap'::jsonb -> 'customRules',
  jsonb_build_array(jsonb_build_object('id', :'a_focus', 'filter', jsonb_build_object(
    'type', 'focus', 'month', '2026-12', 'categoryId', :'a_fun', 'maxCount', 2))),
  'o retrato traz o foco de A'
);
select ok(:'snap'::text not like '%exemplo%', 'e nunca a chave Pix');

-- B desliga todos os vigias: só volta à rodada com um foco do mês corrente.
update public.alert_rules set enabled = false where user_id = :b_id and kind = 'builtin';
set local role service_role;
select ok(not (public.monitor_users() ? :b_id), 'sem vigia ligado, B fica fora da rodada');
reset role;
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
select public.set_month_focus(
  date_trunc('month', now() at time zone 'America/Belem')::date, :'b_food', 3
) as b_focus \gset
reset role;
set local role service_role;
select ok(public.monitor_users() ? :b_id, 'com um foco do mês, B volta à rodada');
reset role;

set local role service_role;
select is(
  public.save_alerts(:a_id, jsonb_build_array(jsonb_build_object(
    'ruleId', :'a_focus', 'monitorKey', 'month_focus', 'dedupeKey', 'focus:teste:2026-12:2:at',
    'payload', jsonb_build_object('type', 'month_focus')))),
  1,
  'o aviso do foco é gravado'
);
select is(
  public.save_alerts(:a_id, jsonb_build_array(jsonb_build_object(
    'ruleId', :'a_focus', 'monitorKey', 'trends', 'dedupeKey', 'focus:outro',
    'payload', jsonb_build_object('type', 'trends')))),
  0,
  'a regra própria não grava aviso de outro vigia'
);
reset role;
select is(
  (select monitor_key || ' ' || persona from public.alerts where dedupe_key = 'focus:teste:2026-12:2:at'),
  'month_focus pirarucu',
  'com a chave do foco e o Pirarucu'
);

-- A exportação (LGPD) traz a chave Pix e as metas.
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is((public.export_my_data() ->> 'format_version')::int >= 10, true, 'exportação na versão 10 ou depois');
select is(
  (select array_agg(g ->> 'name' order by g ->> 'name') from jsonb_array_elements(public.export_my_data() -> 'goals') g),
  array['Reserva', 'Viagem'],
  'com as metas de A, sem a de B'
);
reset role;

select * from finish();
rollback;
