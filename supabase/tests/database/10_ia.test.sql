-- =============================================================================
-- Fatia 8: IA opcional (ADR 0019). Consentimento por pessoa, limite diário e
-- quem pode perguntar ao banco se a IA está liberada.
-- =============================================================================
begin;
select plan(18);

\set a_id '''c0000000-0000-4000-8000-0000000000aa'''
\set b_id '''c0000000-0000-4000-8000-0000000000ba'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000aa","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-0000000000aa","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000ba","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-aa@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-ba@exemplo.test');

-- -----------------------------------------------------------------------------
-- Permissões
-- -----------------------------------------------------------------------------
select ok(
  has_function_privilege('authenticated', 'public.ai_allowed()', 'execute')
  and not has_function_privilege('anon', 'public.ai_allowed()', 'execute'),
  'a pessoa logada pergunta se pode usar a IA; o anônimo não'
);
select ok(
  not has_function_privilege('authenticated', 'public.bot_ai_allowed(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.bot_ai_allowed(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.bot_ai_allowed(uuid)', 'execute'),
  'só o servidor pergunta em nome de alguém (bot)'
);
select ok(
  not has_function_privilege('authenticated', 'private.ai_gate(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.ai_consent_granted(uuid)', 'execute'),
  'as funções internas ficam fechadas'
);

-- -----------------------------------------------------------------------------
-- Consentimento
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is(public.ai_allowed(), 'off', 'sem consentimento, a IA está desligada');
reset role;
select is(
  (select count(*)::int from private.rate_limits where key = 'ai:' || :a_id),
  0,
  'desligada não gasta cota'
);

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select lives_ok(
  $$insert into public.consents (kind, policy_version, granted) values ('ai_processing', '2026-12-08', true)$$,
  'a pessoa liga a IA registrando o consentimento'
);
select is(public.ai_allowed(), 'ok', 'com consentimento, liberada');
select throws_ok(
  $$insert into public.consents (kind, policy_version, granted) values ('marketing', '2026-12-08', true)$$,
  '23514', null,
  'tipo de consentimento fora da lista é recusado'
);
reset role;

-- -----------------------------------------------------------------------------
-- Limite diário: 40 chamadas (a primeira já foi acima)
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from generate_series(1, 39) where public.ai_allowed() = 'ok'),
  39,
  'até 40 chamadas no dia passam'
);
select is(public.ai_allowed(), 'rate_limited', 'a 41ª é barrada');
reset role;
select is(
  (select window_start from private.rate_limits where key = 'ai:' || :a_id),
  date_trunc('day', now() at time zone 'America/Belem') at time zone 'America/Belem',
  'a cota conta pelo dia de Belém, que vira à meia-noite local'
);

-- -----------------------------------------------------------------------------
-- Desligar: vale a linha mais recente
-- -----------------------------------------------------------------------------
insert into public.consents (user_id, kind, policy_version, granted, created_at)
values (:a_id, 'ai_processing', '2026-12-08', false, now() + interval '1 second');
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is(public.ai_allowed(), 'off', 'desligou, a IA para na hora');
reset role;

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select throws_ok('select public.ai_allowed()', null, null, 'sem 2FA (aal1), não pergunta');
reset role;

-- -----------------------------------------------------------------------------
-- Isolamento e bot
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from public.consents where kind = 'ai_processing'),
  0,
  'B não vê o consentimento de A'
);
select is(public.ai_allowed(), 'off', 'o consentimento de A não liga a IA de B');
reset role;

select is(public.bot_ai_allowed(:b_id), 'off', 'bot: B sem consentimento, desligada');
insert into public.consents (user_id, kind, policy_version, granted)
values (:b_id, 'ai_processing', '2026-12-08', true);
select is(public.bot_ai_allowed(:b_id), 'ok', 'bot: B ligou, liberada');
select is(public.bot_ai_allowed(null), 'off', 'bot: sem pessoa, desligada');

select * from finish();
rollback;
