-- =============================================================================
-- Fatia 7b: avisos dos vigias pelo Telegram. Horário de silêncio editável só
-- pela dona, telegram_sent_at só pelo servidor, e a reivindicação de avisos
-- (uma vez só, por pessoa, só o canal telegram, depois do vínculo e até 2 dias).
-- =============================================================================
begin;
select plan(30);

\set a_id '''c0000000-0000-4000-8000-0000000000a9'''
\set b_id '''c0000000-0000-4000-8000-0000000000b9'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a9","role":"authenticated","aal":"aal2"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000b9","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a9@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b9@exemplo.test');

-- -----------------------------------------------------------------------------
-- Permissões
-- -----------------------------------------------------------------------------
select ok(
  not has_function_privilege('authenticated', 'public.telegram_delivery_targets()', 'execute')
  and not has_function_privilege('authenticated', 'public.claim_telegram_alerts(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.release_telegram_alerts(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.claim_telegram_alerts(uuid)', 'execute'),
  'ninguém logado entrega, reivindica ou devolve aviso'
);
select ok(
  has_function_privilege('service_role', 'public.telegram_delivery_targets()', 'execute')
  and has_function_privilege('service_role', 'public.claim_telegram_alerts(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.release_telegram_alerts(uuid, uuid[])', 'execute'),
  'o servidor (service_role) executa as três'
);

-- -----------------------------------------------------------------------------
-- Dados: A vinculada há 1 hora; B com vínculo também (para o isolamento).
-- -----------------------------------------------------------------------------
insert into public.telegram_links (user_id, chat_id, linked_at)
values (:a_id, 9001, now() - interval '1 hour'), (:b_id, 9002, now() - interval '1 hour');

select id as a_dup_rule from public.alert_rules where user_id = :a_id and monitor_key = 'duplicate_charge' \gset
select id as a_unusual_rule from public.alert_rules where user_id = :a_id and monitor_key = 'unusual_spend' \gset
select id as a_cat from public.categories where user_id = :a_id and name = 'Mercado' \gset
select id as a_cat_up from public.categories where user_id = :a_id and name = 'Lazer' \gset
select id as a_cat_down from public.categories where user_id = :a_id and name = 'Transporte' \gset
insert into public.accounts (user_id, name, kind) values (:a_id, 'Inter', 'checking') returning id as a_acc \gset
insert into public.transactions (user_id, account_id, amount_cents, occurred_on, description)
values (:a_id, :'a_acc', -48000, '2026-12-08', 'Feira grande') returning id as a_tx \gset
insert into public.transactions (user_id, account_id, amount_cents, occurred_on, description)
values (:a_id, :'a_acc', -2590, '2026-12-08', 'Uber da madrugada') returning id as a_tx_list \gset

-- O vigia de gasto fora do normal só fica no app.
update public.alert_rules set channel = 'app' where id = :'a_unusual_rule';

insert into public.alerts (user_id, rule_id, monitor_key, persona, dedupe_key, payload, created_at, read_at)
values
  -- vai: canal telegram, depois do vínculo, não lido (o primeiro da fila)
  (:a_id, :'a_dup_rule', 'duplicate_charge', 'coruja', 'vai-1',
   jsonb_build_object('type', 'unusual_spend', 'transactionId', :'a_tx', 'categoryId', :'a_cat',
     'occurredOn', '2026-12-08', 'amountCents', 48000, 'typicalCents', 12000),
   now() - interval '1 minute', null),
  -- vai também: nomes só dentro de listas (up/down das tendências e
  -- transactions[].id da cobrança repetida), no mesmo payload para cobrir os dois
  (:a_id, :'a_dup_rule', 'duplicate_charge', 'coruja', 'vai-2',
   jsonb_build_object(
     'up', jsonb_build_array(jsonb_build_object('categoryId', :'a_cat_up', 'currentCents', 30000)),
     'down', jsonb_build_array(jsonb_build_object('categoryId', :'a_cat_down', 'currentCents', 1000)),
     'transactions', jsonb_build_array(jsonb_build_object('id', :'a_tx_list', 'amountCents', 2590))),
   now(), null),
  -- não vai: canal app
  (:a_id, :'a_unusual_rule', 'unusual_spend', 'onca', 'app-1', '{"type":"x"}', now(), null),
  -- não vai: antes do vínculo
  (:a_id, :'a_dup_rule', 'duplicate_charge', 'coruja', 'antigo-1', '{"type":"x"}', now() - interval '2 hours', null),
  -- não vai: já lido no app
  (:a_id, :'a_dup_rule', 'duplicate_charge', 'coruja', 'lido-1', '{"type":"x"}', now(), now());

-- -----------------------------------------------------------------------------
-- Horário de silêncio: só a dona ajusta, e só ele
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select lives_ok(
  $$update public.telegram_links set quiet_start = '23:00', quiet_end = '06:30'$$,
  'a pessoa ajusta o próprio silêncio'
);
select is(
  (select row(quiet_start, quiet_end)::text from public.telegram_links),
  row(time '23:00', time '06:30')::text,
  'e lê o que gravou'
);
select throws_ok(
  $$update public.telegram_links set quiet_start = '24:00'$$,
  '23514', null,
  'o banco recusa 24:00, que travaria a entrega'
);
select throws_ok(
  $$update public.telegram_links set chat_id = 1$$,
  '42501', null,
  'não troca o chat do vínculo'
);
select throws_ok(
  $$update public.alerts set telegram_sent_at = now()$$,
  '42501', null,
  'não marca aviso como enviado pelo Telegram'
);
select is(
  (select (public.export_my_data() -> 'telegram_link' ->> 'quiet_start')),
  '23:00',
  'a exportação (versão 7) leva o horário de silêncio'
);
reset role;

select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
update public.telegram_links set quiet_start = '00:00' where user_id = :a_id;
reset role;
select is(
  (select quiet_start from public.telegram_links where user_id = :a_id),
  time '23:00',
  'B não mexe no silêncio da A'
);
select is(
  (select quiet_start from public.telegram_links where user_id = :b_id),
  time '22:00',
  'o padrão é das 22h às 7h'
);

-- -----------------------------------------------------------------------------
-- Quem recebe e o que recebe
-- -----------------------------------------------------------------------------
set local role service_role;
select is(
  (select jsonb_agg(t -> 'userId') from jsonb_array_elements(public.telegram_delivery_targets()) t),
  jsonb_build_array(:a_id::text),
  'só quem tem aviso para receber entra na entrega'
);
select is(
  (select t ->> 'quietStart' from jsonb_array_elements(public.telegram_delivery_targets()) t),
  '23:00',
  'com o horário de silêncio da pessoa'
);

select public.claim_telegram_alerts(:a_id) as claimed \gset
select is(jsonb_array_length(:'claimed'::jsonb -> 'alerts'), 2, 'reivindica só os avisos que valem');
select is(:'claimed'::jsonb -> 'alerts' -> 0 -> 'payload' ->> 'transactionId', :'a_tx', 'com o payload');
select is(:'claimed'::jsonb -> 'transactions' ->> :'a_tx', 'Feira grande', 'e a descrição do lançamento citado');
select is(:'claimed'::jsonb -> 'categories' ->> :'a_cat', 'Mercado', 'e o nome da categoria citada');
select is(:'claimed'::jsonb -> 'categories' ->> :'a_cat_up', 'Lazer', 'categoria dentro da lista up');
select is(:'claimed'::jsonb -> 'categories' ->> :'a_cat_down', 'Transporte', 'categoria dentro da lista down');
select is(
  :'claimed'::jsonb -> 'transactions' ->> :'a_tx_list',
  'Uber da madrugada',
  'lançamento dentro da lista transactions'
);
select is(
  (select count(*)::int from jsonb_object_keys(:'claimed'::jsonb -> 'categories')),
  3,
  'só as categorias citadas, não as outras da pessoa'
);
select is(:'claimed'::jsonb -> 'accounts', '{}'::jsonb, 'conta que o aviso não cita não vai junto');
select is(
  jsonb_array_length(public.claim_telegram_alerts(:a_id) -> 'alerts'),
  0,
  'reivindicado uma vez, não sai de novo'
);
select is(public.telegram_delivery_targets(), '[]'::jsonb, 'e a pessoa sai da entrega');
select is(
  jsonb_array_length(public.claim_telegram_alerts(:b_id) -> 'alerts'),
  0,
  'B não reivindica os avisos da A'
);
select is(public.claim_telegram_alerts(:b_id) -> 'transactions', '{}'::jsonb, 'nem lê descrições da A');

select is(
  public.release_telegram_alerts(:b_id, array[(:'claimed'::jsonb -> 'alerts' -> 0 ->> 'id')::uuid]),
  0,
  'B não devolve aviso da A'
);
select is(
  public.release_telegram_alerts(:a_id, array[(:'claimed'::jsonb -> 'alerts' -> 0 ->> 'id')::uuid]),
  1,
  'envio falhou: o aviso volta para a fila'
);
select is(jsonb_array_length(public.claim_telegram_alerts(:a_id) -> 'alerts'), 1, 'e sai na rodada seguinte');
reset role;

-- Aviso com mais de 2 dias fica só no app.
update public.alerts set telegram_sent_at = null, created_at = now() - interval '3 days'
where user_id = :a_id and dedupe_key = 'vai-1';
update public.telegram_links set linked_at = now() - interval '10 days' where user_id = :a_id;
update public.alerts set read_at = now() where user_id = :a_id and dedupe_key = 'antigo-1';
set local role service_role;
select is(jsonb_array_length(public.claim_telegram_alerts(:a_id) -> 'alerts'), 0, 'aviso velho não vai ao Telegram');
reset role;

-- Desvinculado, não recebe nada.
update public.alerts set created_at = now() where user_id = :a_id and dedupe_key = 'vai-1';
update public.telegram_links set chat_id = null where user_id = :a_id;
set local role service_role;
select is(jsonb_array_length(public.claim_telegram_alerts(:a_id) -> 'alerts'), 0, 'sem chat vinculado, nada é reivindicado');
reset role;

select * from finish();
rollback;
