-- =============================================================================
-- Muse público (ADR 0031, revisão de 17/12/2026). A mcp_grant aceita cliente
-- público só com o redirect exato do Muse; qualquer outro público continua
-- recusado, e o confidencial segue valendo.
-- =============================================================================
begin;
select plan(5);

\set a_id '''c0000000-0000-4000-8000-000000000a31'''
\set muse '''c0000000-0000-4000-8000-00000000c131'''
\set lookalike '''c0000000-0000-4000-8000-00000000c231'''
\set other_host '''c0000000-0000-4000-8000-00000000c331'''
\set confidential '''c0000000-0000-4000-8000-00000000c431'''

select json_build_object(
  'sub', :a_id, 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - 30))
)::text as a_fresh \gset

insert into auth.users (instance_id, id, aud, role, email)
values ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a31@exemplo.test');

insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_type, token_endpoint_auth_method, client_name)
values
  (:muse, 'dynamic', 'https://agent.meta.ai/api/hatch/oauth/callback', 'authorization_code,refresh_token', 'public', 'none', 'Muse'),
  (:lookalike, 'dynamic', 'https://agent.meta.ai/api/hatch/oauth/callback/../outra', 'authorization_code', 'public', 'none', 'Muse'),
  (:other_host, 'dynamic', 'https://exemplo.test/callback', 'authorization_code', 'public', 'none', 'Muse'),
  (:confidential, 'manual', 'https://claude.ai/api/mcp/auth_callback', 'authorization_code,refresh_token', 'confidential', 'client_secret_post', 'Claude (teste)');

select set_config('request.jwt.claims', :'a_fresh', true) \gset
set local role authenticated;
select lives_ok(format('select public.mcp_grant(%L)', :muse), 'Muse público com o redirect exato concede');
select throws_ok(format('select public.mcp_grant(%L)', :lookalike), 'P0002', null, 'público com redirect parecido é recusado');
select throws_ok(format('select public.mcp_grant(%L)', :other_host), 'P0002', null, 'público de outro endereço é recusado, mesmo com o nome Muse');
select lives_ok(format('select public.mcp_grant(%L)', :confidential), 'cliente confidencial segue valendo');
select is(
  (select array_agg(client_id order by client_id) from public.mcp_grants_list()),
  array[:muse::uuid, :confidential::uuid], 'só as duas concessões válidas aparecem'
);
reset role;

select * from finish();
rollback;
