-- =============================================================================
-- Fatia 13a: transcrição de áudio no bot (aditivo ao ADR 0019). Consentimento
-- próprio, cota em segundos pelo dia de Belém e quem pode perguntar.
-- =============================================================================
begin;
select plan(21);

\set a_id '''c0000000-0000-4000-8000-0000000000c1'''
\set b_id '''c0000000-0000-4000-8000-0000000000c2'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000c1","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-c1@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-c2@exemplo.test');

-- -----------------------------------------------------------------------------
-- Permissões
-- -----------------------------------------------------------------------------
select ok(
  not has_function_privilege('authenticated', 'public.bot_transcription_allowed(uuid, integer, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.bot_transcription_allowed(uuid, integer, boolean)', 'execute')
  and has_function_privilege('service_role', 'public.bot_transcription_allowed(uuid, integer, boolean)', 'execute'),
  'só o servidor (bot) pergunta se pode transcrever'
);
select ok(
  not has_function_privilege('authenticated', 'private.consent_granted(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.daily_quota_hit(text, integer, integer, boolean)', 'execute'),
  'as funções internas ficam fechadas'
);

-- -----------------------------------------------------------------------------
-- Consentimento próprio
-- -----------------------------------------------------------------------------
select is(public.bot_transcription_allowed(:a_id, 5), 'off', 'sem consentimento, não transcreve');
select is(
  (select count(*)::int from private.rate_limits where key = 'stt:' || :a_id),
  0,
  'desligado não gasta cota'
);

insert into public.consents (user_id, kind, policy_version, granted)
values (:a_id, 'ai_processing', '2026-12-08', true);
select is(
  public.bot_transcription_allowed(:a_id, 5),
  'off',
  'o "sim" da IA de texto não liga a transcrição'
);

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select lives_ok(
  $$insert into public.consents (kind, policy_version, granted) values ('voice_transcription', '2026-12-17', true)$$,
  'a pessoa liga a transcrição no app (aal2)'
);
reset role;

select is(public.bot_transcription_allowed(:a_id, 5, false), 'ok', 'só conferir: cabe');
select is(
  (select count(*)::int from private.rate_limits where key = 'stt:' || :a_id),
  0,
  'só conferir não gasta cota'
);

select is(public.bot_transcription_allowed(:a_id, 5), 'ok', 'com consentimento, transcreve');
select is(
  (select hits from private.rate_limits where key = 'stt:' || :a_id),
  10,
  'áudio curto conta o mínimo cobrado, 10 s'
);
select is(public.bot_transcription_allowed(:a_id, 25), 'ok', 'áudio de 25 s passa');
select is(
  (select hits from private.rate_limits where key = 'stt:' || :a_id),
  35,
  'os segundos somam'
);
select is(
  (select window_start from private.rate_limits where key = 'stt:' || :a_id),
  date_trunc('day', now() at time zone 'America/Belem') at time zone 'America/Belem',
  'a cota conta pelo dia de Belém'
);

-- -----------------------------------------------------------------------------
-- Teto do dia: 300 s
-- -----------------------------------------------------------------------------
select is(
  (select count(*)::int from generate_series(1, 8) where public.bot_transcription_allowed(:a_id, 30) = 'ok'),
  8,
  'até 300 s no dia passam (35 + 8 × 30 = 275)'
);
select is(public.bot_transcription_allowed(:a_id, 30), 'rate_limited', 'passou de 300 s, barra');
select is(
  (select hits from private.rate_limits where key = 'stt:' || :a_id),
  275,
  'o áudio barrado não soma no contador'
);
select is(public.bot_transcription_allowed(:a_id, 25), 'ok', 'um áudio que ainda cabe passa (275 + 25 = 300)');

select throws_ok(
  format('select public.bot_transcription_allowed(%L, 31)', :a_id),
  '22023', null,
  'áudio acima de 30 s é recusado'
);
select throws_ok(
  format('select public.bot_transcription_allowed(%L, 0)', :a_id),
  '22023', null,
  'duração zero é recusada'
);

-- -----------------------------------------------------------------------------
-- Desligar vale na hora; isolamento
-- -----------------------------------------------------------------------------
insert into public.consents (user_id, kind, policy_version, granted, created_at)
values (:a_id, 'voice_transcription', '2026-12-17', false, now() + interval '1 second');
select is(public.bot_transcription_allowed(:a_id, 5), 'off', 'desligou, para na hora');
select is(public.bot_transcription_allowed(:b_id, 5), 'off', 'o consentimento de A não liga o de B');

select * from finish();
rollback;
