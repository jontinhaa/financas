-- =============================================================================
-- Fatia 6b: avisos dos vigias, retrato para o servidor e agenda (ADR 0009 e
-- 0017). A pessoa só lê, marca como lido e dispensa; quem cria é o servidor.
-- =============================================================================
begin;
select plan(34);

\set a_id '''c0000000-0000-4000-8000-0000000000a7'''
\set b_id '''c0000000-0000-4000-8000-0000000000b7'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a7","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-0000000000a7","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000b7","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a7@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b7@exemplo.test');

-- -----------------------------------------------------------------------------
-- Personagens e agenda
-- -----------------------------------------------------------------------------
select is(
  (select jsonb_object_agg(monitor_key, persona) from public.alert_rules where user_id = :a_id),
  '{"duplicate_charge":"coruja","unusual_spend":"onca","budget_threshold":"jabuti","trends":"arara","monthly_close":"pirarucu","wish_check":"preguica","recurring_change":"boto","annual_bill":"formiga","fee_spotted":"morcego"}'::jsonb,
  'conta nova ganha os 5 vigias, cada um com o seu personagem'
);
select is(
  (select schedule from cron.job where jobname = 'monitors-tick'),
  '*/15 * * * *',
  'a rodada dos vigias está agendada a cada 15 minutos'
);
select ok(
  exists (select 1 from cron.job where jobname = 'alerts-retention' and command like '%180 days%'),
  'avisos com mais de 180 dias são apagados todo dia'
);
select ok(
  not has_function_privilege('authenticated', 'public.monitor_snapshot(uuid, date, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.save_alerts(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.monitor_users()', 'execute')
  and not has_function_privilege('authenticated', 'private.invoke_monitors()', 'execute'),
  'só o servidor lê o retrato, grava aviso e lista quem tem vigia'
);
select ok(
  has_function_privilege('service_role', 'public.monitor_snapshot(uuid, date, date)', 'execute')
  and has_function_privilege('service_role', 'public.save_alerts(uuid, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.monitor_users()', 'execute'),
  'o servidor (service_role) executa as três'
);

-- -----------------------------------------------------------------------------
-- Dados: A tem um gasto com reembolso; B tem um gasto.
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'b_acc', -4500, '2026-12-05', 'Gasto da B') returning id as b_tx \gset
reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta A', 'checking') returning id as a_acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'a_acc', -12000, '2026-12-05', 'Almoço da A') returning id as a_tx \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'a_acc', -3000, '2026-07-31', 'Fora da janela') returning id as a_old \gset
insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents)
values (:'a_tx', 'Nome Secreto', 4000);
reset role;

select id as a_rule from public.alert_rules where user_id = :a_id and monitor_key = 'duplicate_charge' \gset
select id as b_rule from public.alert_rules where user_id = :b_id and monitor_key = 'duplicate_charge' \gset

-- -----------------------------------------------------------------------------
-- Retrato (como o servidor chama)
-- -----------------------------------------------------------------------------
set local role service_role;
select public.monitor_snapshot(:a_id, '2026-08-01', '2027-01-01') as snap \gset

select is(
  (select jsonb_agg(t ->> 'description') from jsonb_array_elements(:'snap'::jsonb -> 'transactions') t),
  '["Almoço da A"]'::jsonb,
  'o retrato traz só os lançamentos da pessoa, dentro da janela'
);
select is((:'snap'::jsonb ->> 'firstActivity'), '2026-07-31', 'o primeiro lançamento conta mesmo fora da janela');
select is(
  (:'snap'::jsonb -> 'reimbursements' -> 0),
  jsonb_build_object('expenseTransactionId', :'a_tx', 'amountCents', 4000, 'settledTransactionId', null),
  'do reembolso, só ids e valor'
);
select ok(position('Nome Secreto' in :'snap') = 0, 'o nome de quem deve nunca sai no retrato');
select is(jsonb_array_length(:'snap'::jsonb -> 'rules'), 9, 'o retrato traz os vigias ligados');
select is(
  (select r ->> 'localTime' from jsonb_array_elements(:'snap'::jsonb -> 'rules') r where r ->> 'monitorKey' = 'unusual_spend'),
  '20:00',
  'a hora da regra vem como HH:MM'
);
select ok(
  (public.monitor_users() @> to_jsonb(array[:a_id, :b_id])),
  'quem tem vigia ligado entra na rodada'
);

-- -----------------------------------------------------------------------------
-- Gravação idempotente
-- -----------------------------------------------------------------------------
\set alert_json '''[{"ruleId":"__RULE__","monitorKey":"duplicate_charge","dedupeKey":"dup:x:y","payload":{"type":"duplicate_charge"}}]'''
select replace(:alert_json, '__RULE__', :'a_rule')::jsonb as a_batch \gset
select replace(:alert_json, '__RULE__', :'b_rule')::jsonb as b_batch \gset

select is(public.save_alerts(:a_id, :'a_batch'), 1, 'o servidor grava o aviso novo');
select is(public.save_alerts(:a_id, :'a_batch'), 0, 'a mesma chave na rodada seguinte não repete o aviso');
select is(public.save_alerts(:a_id, :'b_batch'), 0, 'regra de outra pessoa é descartada');
select throws_ok(
  format($$select public.save_alerts(%L, '{"nao":"lista"}')$$, :a_id),
  '22023', null,
  'lote que não é lista é recusado'
);
reset role;

-- Conferências direto nas tabelas (o service_role não tem GRANT nelas).
select ok(
  (select count(*) from jsonb_array_elements(:'snap'::jsonb -> 'categories')) > 0
  and not exists (
    select 1 from jsonb_array_elements(:'snap'::jsonb -> 'categories') c
    join public.categories x on x.id = (c ->> 'id')::uuid
    where x.user_id <> :a_id
  ),
  'as categorias do retrato são todas da pessoa'
);
select is(
  (select persona from public.alerts where user_id = :a_id),
  'coruja',
  'o aviso leva o personagem da regra'
);

-- -----------------------------------------------------------------------------
-- A pessoa só lê, marca como lido e dispensa
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select id as a_alert from public.alerts \gset

select is((select count(*)::int from public.alerts), 1, 'A vê o próprio aviso');
select throws_ok(
  format($$insert into public.alerts (rule_id, monitor_key, persona, dedupe_key, payload) values (%L, 'duplicate_charge', 'coruja', 'falso', '{}')$$, :'a_rule'),
  '42501', null,
  'ninguém cria aviso pela API'
);
select lives_ok(
  format($$update public.alerts set read_at = now() where id = %L$$, :'a_alert'),
  'A marca o aviso como lido'
);
select isnt((select read_at from public.alerts where id = :'a_alert'), null, 'o aviso ficou lido');
select throws_ok(
  format($$update public.alerts set payload = '{}' where id = %L$$, :'a_alert'),
  '42501', null,
  'A não reescreve o aviso'
);
select is(
  (select (public.export_my_data() ->> 'format_version')::int >= 5),
  true,
  'a exportação está na versão 5 ou depois (com os avisos)'
);
select is(
  (select jsonb_array_length(public.export_my_data() -> 'alerts')),
  1,
  'a exportação leva os avisos'
);
reset role;

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select is((select count(*)::int from public.alerts), 0, 'sem 2FA (aal1), A não vê aviso');
reset role;

select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
select is((select count(*)::int from public.alerts where user_id = :a_id), 0, 'B não vê o aviso de A');
update public.alerts set dismissed_at = now() where id = :'a_alert';
reset role;
select is(
  (select dismissed_at from public.alerts where id = :'a_alert'),
  null,
  'B não dispensa o aviso de A'
);

set local role anon;
select throws_ok('select count(*) from public.alerts', '42501', null, 'anônimo não lê aviso');
reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select throws_ok(
  format($$delete from public.alerts where id = %L$$, :'a_alert'),
  '42501', null,
  'ninguém apaga aviso pela API: apagar soltaria a trava da chave'
);
select lives_ok(
  format($$update public.alerts set dismissed_at = now() where id = %L$$, :'a_alert'),
  'A dispensa o próprio aviso'
);
select is(
  (select payload from public.alerts where id = :'a_alert'),
  '{}'::jsonb,
  'dispensar apaga o conteúdo do aviso na hora'
);
update public.alerts set dismissed_at = null where id = :'a_alert';
select isnt(
  (select dismissed_at from public.alerts where id = :'a_alert'),
  null,
  'a dispensa não tem volta'
);
reset role;

set local role service_role;
select is(
  public.save_alerts(:a_id, :'a_batch'),
  0,
  'o aviso dispensado não volta na rodada seguinte'
);
reset role;

select * from finish();
rollback;
