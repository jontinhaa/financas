-- =============================================================================
-- Fatia 14: geladeira de desejos e simulação pelo bot (ADR 0026). A tabela,
-- do jeito que o app chama (authenticated com aal2), e as funções do bot,
-- que só o servidor executa e que só enxergam a pessoa informada.
-- =============================================================================
begin;
select plan(41);

\set a_id '''c0000000-0000-4000-8000-000000000a14'''
\set b_id '''c0000000-0000-4000-8000-000000000b14'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a14","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a14","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000b14","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a14@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b14@exemplo.test');

select is(
  (select persona from public.alert_rules where user_id = :a_id and monitor_key = 'wish_check'),
  'preguica',
  'conta nova ganha a Preguiça (wish_check)'
);
select is(
  (select to_char(local_time, 'HH24:MI') || ' ' || cadence from public.alert_rules where user_id = :a_id and monitor_key = 'wish_check'),
  '19:00 daily',
  'a geladeira pergunta às 19h'
);

-- B tem um cartão e um desejo (para os testes de isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind, card_closing_day, card_due_day)
values ('Cartão B', 'credit_card', 3, 10) returning id as b_card \gset
insert into public.wishes (title, amount_cents) values ('bicicleta', 90000) returning id as b_wish \gset
reset role;

-- -----------------------------------------------------------------------------
-- A tabela, pelo app
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;

insert into public.accounts (name, kind, card_closing_day, card_due_day, card_limit_cents)
values ('Inter', 'credit_card', 3, 10, 500000) returning id as card \gset

select lives_ok(
  $$insert into public.wishes (id, title, amount_cents, installment_count) values ('d0000000-0000-4000-8000-000000000001', 'fone', 30000, 3)$$,
  'A guarda um desejo'
);
select is(
  (select remind_on - (now() at time zone 'America/Belem')::date from public.wishes where id = 'd0000000-0000-4000-8000-000000000001'),
  7,
  'a pergunta fica para daqui a 7 dias'
);
select is(
  (select status || ' ' || coalesce(decided_on::text, 'null') from public.wishes where id = 'd0000000-0000-4000-8000-000000000001'),
  'waiting null',
  'nasce esperando, sem data de decisão'
);
select throws_ok(
  $$insert into public.wishes (title, amount_cents) values ('nada', 0)$$,
  '23514', null, 'valor zero é recusado'
);
select throws_ok(
  $$insert into public.wishes (title, amount_cents, installment_count) values ('tv', 100, 49)$$,
  '23514', null, '49 parcelas são recusadas'
);
select throws_ok(
  $$insert into public.wishes (title, amount_cents) values ('   ', 100)$$,
  '23514', null, 'nome em branco é recusado'
);
select throws_ok(
  $$insert into public.wishes (title, amount_cents, remind_on) values ('tv', 100, current_date + 120)$$,
  '23514', null, 'pergunta a mais de 90 dias é recusada'
);
select throws_ok(
  format($$insert into public.wishes (title, amount_cents, account_id) values ('tv', 100, %L)$$, :'b_card'),
  '23503', null, 'desejo na conta de outra pessoa cai no FK composto'
);
select throws_ok(
  $$insert into public.wishes (title, amount_cents, status) values ('tv', 100, 'gave_up')$$,
  '42501', null, 'o status não entra no insert'
);
select throws_ok(
  $$update public.wishes set decided_on = current_date$$,
  '42501', null, 'a data da decisão é só do trigger'
);

update public.wishes set status = 'gave_up' where id = 'd0000000-0000-4000-8000-000000000001';
select is(
  (select decided_on from public.wishes where id = 'd0000000-0000-4000-8000-000000000001'),
  (now() at time zone 'America/Belem')::date,
  'desistir grava o dia da decisão (Belém)'
);
update public.wishes set title = 'fone sem fio' where id = 'd0000000-0000-4000-8000-000000000001';
select is(
  (select decided_on from public.wishes where id = 'd0000000-0000-4000-8000-000000000001'),
  (now() at time zone 'America/Belem')::date,
  'mudar o nome não mexe na data da decisão'
);
update public.wishes set status = 'waiting' where id = 'd0000000-0000-4000-8000-000000000001';
select is(
  (select decided_on from public.wishes where id = 'd0000000-0000-4000-8000-000000000001'),
  null,
  'desfazer a decisão limpa a data'
);

select is((select count(*)::int from public.wishes), 1, 'A só vê os próprios desejos');
update public.wishes set title = 'roubado' where id = :'b_wish';
delete from public.wishes where id = :'b_wish';
reset role;
select is((select title from public.wishes where id = :'b_wish'), 'bicicleta', 'A não muda nem apaga o desejo de B');

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select is((select count(*)::int from public.wishes), 0, 'sem o 2FA (aal1), A não vê nada');
select throws_ok(
  $$insert into public.wishes (title, amount_cents) values ('tv', 100)$$,
  '42501', null, 'nem grava'
);
reset role;

set local role anon;
select throws_ok($$select * from public.wishes$$, '42501', null, 'o anônimo não lê a tabela');
reset role;

-- -----------------------------------------------------------------------------
-- Funções do bot
-- -----------------------------------------------------------------------------
select ok(
  not has_function_privilege('authenticated', 'public.bot_card_snapshot(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_create_wish(uuid, uuid, text, bigint, smallint, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_wish(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_wishes(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_undo_wish(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_decide_wish(uuid, uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.bot_decide_wish(uuid, uuid, text)', 'execute'),
  'ninguém logado executa as funções novas do bot'
);

set local role service_role;
select is(
  (select jsonb_array_length(public.bot_card_snapshot(:a_id))),
  1,
  'o retrato dos cartões traz só o cartão de A'
);
select is(
  (select public.bot_card_snapshot(:a_id) -> 0 ->> 'limitCents'),
  '500000',
  'com o limite'
);

select is(
  (select public.bot_create_wish(:a_id, 'd0000000-0000-4000-8000-000000000002', ' tênis ', 45000, null, :'card') ->> 'title'),
  'tênis',
  'o bot guarda um desejo (nome aparado)'
);
select is(
  (select public.bot_create_wish(:a_id, 'd0000000-0000-4000-8000-000000000002', 'tênis', 45000, null, null) ->> 'amountCents'),
  '45000',
  'o mesmo id de novo não cria outro'
);
select is(jsonb_array_length(public.bot_wishes(:a_id)), 2, 'A tem dois desejos');
select is(
  public.bot_create_wish(:a_id, :'b_wish', 'invasor', 100, null, null),
  null,
  'usar o id do desejo de B não devolve nem muda nada'
);
select is(public.bot_wish(:a_id, :'b_wish'), null, 'A não lê o desejo de B pelo bot');
select is(jsonb_array_length(public.bot_wishes(:a_id)), 2, 'a lista do bot traz só os de A');

-- O lembrete da Preguiça já saiu para o tênis.
reset role;
insert into public.alerts (user_id, rule_id, monitor_key, persona, dedupe_key, payload)
select :a_id, r.id, 'wish_check', 'preguica', 'wish:d0000000-0000-4000-8000-000000000002:2026-12-20',
  '{"type":"wish_check","wishId":"d0000000-0000-4000-8000-000000000002","amountCents":45000,"remindOn":"2026-12-20"}'
from public.alert_rules r where r.user_id = :a_id and r.monitor_key = 'wish_check';
set local role service_role;

select is(
  (select public.bot_decide_wish(:a_id, 'd0000000-0000-4000-8000-000000000002', 'gave_up') ->> 'changed'),
  'true',
  'Desisti muda o status'
);
reset role;
select ok(
  (select read_at is not null from public.alerts where user_id = :a_id and monitor_key = 'wish_check'),
  'e marca o lembrete como lido'
);
set local role service_role;
select is(
  (select public.bot_decide_wish(:a_id, 'd0000000-0000-4000-8000-000000000002', 'bought') ->> 'changed'),
  'false',
  'desejo já decidido não muda com outro botão'
);
select is(
  public.bot_decide_wish(:a_id, :'b_wish', 'gave_up'),
  null,
  'botão forjado com o desejo de B não faz nada'
);
select throws_ok(
  format($$select public.bot_decide_wish(%L, %L, 'waiting')$$, :a_id, 'd0000000-0000-4000-8000-000000000002'),
  '22023', null, 'status fora dos botões é recusado'
);
select is(
  public.bot_undo_wish(:a_id, 'd0000000-0000-4000-8000-000000000002'),
  'missing',
  'Desfazer só apaga desejo ainda esperando'
);
select throws_ok(
  format($$select public.bot_create_wish(%L, gen_random_uuid(), 'fone', 100000000001, null, null)$$, :a_id),
  '22023', 'desejo inválido', 'valor fora da faixa é recusado antes do insert (sem ecoar a linha)'
);
select throws_ok(
  format($$select public.bot_create_wish(%L, gen_random_uuid(), '  ', 100, null, null)$$, :a_id),
  '22023', 'desejo inválido', 'nome em branco também'
);

-- O nome do desejo nunca sai no retrato dos vigias (ADR 0026).
select ok(
  (public.monitor_snapshot(:a_id, (now() at time zone 'America/Belem')::date - 1,
    (now() at time zone 'America/Belem')::date + 30) -> 'wishes') @> '[{"id":"d0000000-0000-4000-8000-000000000001"}]',
  'o retrato traz o desejo esperando de A'
);
select ok(
  public.monitor_snapshot(:a_id, (now() at time zone 'America/Belem')::date - 1,
    (now() at time zone 'America/Belem')::date + 30)::text not like '%fone%',
  'sem o nome do desejo'
);
reset role;

-- A exportação (LGPD) traz os desejos da pessoa, e só os dela.
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is((public.export_my_data() ->> 'format_version')::int >= 8, true, 'exportação na versão 8 ou depois');
select is(
  (select array_agg(e ->> 'title' order by e ->> 'title')
   from jsonb_array_elements(public.export_my_data() -> 'wishes') e),
  array['fone sem fio', 'tênis'],
  'com os desejos de A, sem o de B'
);
reset role;

select * from finish();
rollback;
