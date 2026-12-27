-- =============================================================================
-- Versões do app (ADR 0041): quem lê, quem publica e o que volta.
-- =============================================================================
begin;
select plan(12);

\set aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a21","role":"authenticated","aal":"aal2"}'''
\set aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a21","role":"authenticated","aal":"aal1"}'''
\set oauth '''{"sub":"c0000000-0000-4000-8000-000000000a21","role":"authenticated","aal":"aal2","client_id":"c0000000-0000-4000-8000-00000000c121"}'''
\set hash 'repeat(''a'', 64)'

set local role service_role;
select is(
  public.publish_app_release('teste', 5, '0.2.0', array['Primeira.'], 1000, :hash, false),
  '{}'::integer[],
  'a primeira versão não tira nenhuma'
);
select lives_ok(
  $$select public.publish_app_release('teste', n, '0.2.' || n, array['Versão ' || n], 1000, repeat('b', 64), n = 7)
    from generate_series(6, 8) n$$,
  'publica as seguintes'
);
select is(
  public.publish_app_release('teste', 8, '0.2.8', array['Trocada.'], 2000, :hash, false),
  array[5],
  'repetir a mesma versão troca a linha, e só a quarta mais antiga sai'
);
select throws_ok(
  $$select public.publish_app_release('outro', 9, '1', array['x'], 1, repeat('a', 64), false)$$,
  '23514', null, 'canal desconhecido é recusado'
);
select throws_ok(
  $$select public.publish_app_release('teste', 9, '1', array['x'], 1, 'curta', false)$$,
  '23514', null, 'soma de verificação torta é recusada'
);
reset role;

select set_config('request.jwt.claims', :aal2, true) \gset
set local role authenticated;
select is(
  (select array_agg(version_code) from public.newer_app_releases('teste', 5)),
  array[8, 7, 6],
  'só as mais novas que a instalada, da maior para a menor'
);
select is(
  (select notes from public.newer_app_releases('teste', 7)),
  array['Trocada.'],
  'com o que mudou'
);
select is(
  (select count(*)::integer from public.newer_app_releases('oficial', 0)),
  0,
  'um canal não vê o outro'
);
select throws_ok(
  $$select public.publish_app_release('teste', 10, '1', array['x'], 1, repeat('a', 64), false)$$,
  '42501', null, 'quem usa o app não publica'
);
select throws_ok(
  $$select * from private.app_releases$$,
  '42501', null, 'nem lê a tabela direto'
);
select set_config('request.jwt.claims', :aal1, true) \gset
select throws_ok(
  $$select * from public.newer_app_releases('teste', 0)$$,
  '42501', null, 'sem o segundo fator não lê'
);
select set_config('request.jwt.claims', :oauth, true) \gset
select throws_ok(
  $$select * from public.newer_app_releases('teste', 0)$$,
  '42501', null, 'cliente OAuth não lê'
);

select * from finish();
rollback;
