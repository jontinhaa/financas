-- =============================================================================
-- Fatia 19: MCP remoto (ADR 0030). O token que o Supabase emite para o Claude
-- (aal1 + client_id) só passa pelo portão com concessão ativa, só nas 6 tabelas
-- do conector, e nunca nas RPCs que exigem aal2. A concessão só nasce com aal2
-- e TOTP recente; cortar para na hora. A exclusão pede prévia de uso único.
-- =============================================================================
begin;
select plan(73);

\set a_id '''c0000000-0000-4000-8000-000000000a19'''
\set b_id '''c0000000-0000-4000-8000-000000000b19'''
\set client_id '''c0000000-0000-4000-8000-00000000c119'''
\set other_client '''c0000000-0000-4000-8000-00000000c219'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a19","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000b19","role":"authenticated","aal":"aal2"}'''
-- Do jeito que a prova da etapa 0 viu o token do Claude.
\set a_claude '''{"sub":"c0000000-0000-4000-8000-000000000a19","role":"authenticated","aal":"aal1","client_id":"c0000000-0000-4000-8000-00000000c119","session_id":"c0000000-0000-4000-8000-00000000d119","amr":[{"method":"oauth_provider/authorization_code","timestamp":1}]}'''
\set a_other_client '''{"sub":"c0000000-0000-4000-8000-000000000a19","role":"authenticated","aal":"aal1","client_id":"c0000000-0000-4000-8000-00000000c219"}'''
\set b_claude '''{"sub":"c0000000-0000-4000-8000-000000000b19","role":"authenticated","aal":"aal1","client_id":"c0000000-0000-4000-8000-00000000c119"}'''
-- Se um dia o Supabase emitir o token do cliente já em aal2, nada muda.
\set a_claude_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a19","role":"authenticated","aal":"aal2","client_id":"c0000000-0000-4000-8000-00000000c119"}'''

-- Sessões do PWA com TOTP recente (agora) e antigo (10 minutos atrás).
select json_build_object(
  'sub', :a_id, 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(
    json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 3600),
    json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - 30)
  )
)::text as a_fresh \gset
select json_build_object(
  'sub', :a_id, 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - 600))
)::text as a_stale \gset

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a19@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b19@exemplo.test');

insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_type, token_endpoint_auth_method, client_name)
values
  (:client_id, 'manual', 'https://claude.ai/api/mcp/auth_callback', 'authorization_code,refresh_token', 'confidential', 'client_secret_post', 'Claude (teste)'),
  (:other_client, 'manual', 'https://exemplo.test/callback', 'authorization_code', 'public', 'none', 'Público (teste)');

-- Pedidos de autorização do Claude, um de A e um de B (como o Auth grava).
insert into auth.oauth_authorizations (id, authorization_id, client_id, user_id, redirect_uri, scope)
values
  (gen_random_uuid(), 'autz-a19', :client_id, :a_id, 'https://claude.ai/api/mcp/auth_callback', 'openid'),
  (gen_random_uuid(), 'autz-b19', :client_id, :b_id, 'https://claude.ai/api/mcp/auth_callback', 'openid');

-- A tem o Telegram vinculado (para o aviso de conexão).
insert into public.telegram_links (user_id, chat_id, linked_at) values (:a_id, 4242, now())
on conflict (user_id) do update set chat_id = excluded.chat_id, linked_at = excluded.linked_at;

-- B tem um lançamento (para isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'b_acc', -5000, '2026-12-01', 'Gasto B') returning id as b_tx \gset
reset role;

-- A tem um pouco de tudo nas 6 tabelas do conector.
select set_config('request.jwt.claims', :'a_fresh', true) \gset
set local role authenticated;
set constraints all immediate;
insert into public.accounts (name, kind) values ('Inter', 'checking') returning id as acc \gset
select id as cat_market from public.categories where name = 'Mercado' \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -12000, '2026-12-05', 'Almoço') returning id as lunch \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', 4000, '2026-12-07', 'Pix da Ana') returning id as pix \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -800, '2026-12-08', 'Café') returning id as coffee \gset
insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents, settled_on, settled_transaction_id)
values (:'lunch', 'Ana', 4000, '2026-12-07', :'pix');
insert into public.budgets (category_id, month, planned_cents) values (:'cat_market', '2026-12-01', 80000);
insert into public.category_rules (pattern, category_id) values ('mercadinho', :'cat_market');
reset role;

-- -----------------------------------------------------------------------------
-- Sem concessão, o token do Claude não vê nada
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_claude, true) \gset
set local role authenticated;
select is((select count(*)::int from public.transactions), 0, 'sem concessão: nenhum lançamento');
select is((select count(*)::int from public.accounts), 0, 'sem concessão: nenhuma conta');
select is((select count(*)::int from public.categories), 0, 'sem concessão: nenhuma categoria');
select throws_ok(
  format($$insert into public.transactions (account_id, amount_cents, occurred_on, description) values (%L, -100, '2026-12-10', 'x')$$, :'acc'),
  '42501', null, 'sem concessão: não lança'
);
select throws_ok(format('select public.mcp_grant(%L)', :client_id), '42501', null, 'o Claude não se concede acesso');
select throws_ok(format('select public.mcp_preview_delete(%L)', :'lunch'), '42501', null, 'sem concessão: não pede prévia de exclusão');
select is(public.mcp_call_gate(), 'no_grant', 'sem concessão: a porta da função mcp não abre');
reset role;

-- -----------------------------------------------------------------------------
-- Conceder: só com aal2 e TOTP recente, só cliente confidencial conhecido
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select throws_ok(format('select public.mcp_grant(%L)', :client_id), '42501', null, 'aal1 não concede');
reset role;

select set_config('request.jwt.claims', :'a_stale', true) \gset
set local role authenticated;
select throws_ok(format('select public.mcp_grant(%L)', :client_id), '28000', null, 'TOTP de 10 minutos atrás não concede (e pede o código)');
reset role;

select set_config('request.jwt.claims', :'a_fresh', true) \gset
set local role authenticated;
select results_eq(
  $$select client_id, has_grant from public.mcp_authorization_client('autz-a19')$$,
  format('values (%L::uuid, false)', :client_id),
  'o pedido de A diz o cliente e que ainda não há concessão'
);
select is_empty($$select * from public.mcp_authorization_client('autz-b19')$$, 'o pedido de B não aparece para A');
select is_empty($$select * from public.mcp_authorization_client('nao-existe')$$, 'pedido inexistente: nada');
select throws_ok(format('select public.mcp_grant(%L)', gen_random_uuid()), 'P0002', null, 'cliente desconhecido é recusado');
select throws_ok(format('select public.mcp_grant(%L)', :other_client), 'P0002', null, 'cliente público é recusado');
select lives_ok(format('select public.mcp_grant(%L)', :client_id), 'aal2 com TOTP recente concede');
select lives_ok(format('select public.mcp_grant(%L)', :client_id), 'conceder de novo não quebra');
select is(
  (select count(*)::int from public.security_events where event = 'oauth_grant_approved'),
  2, 'cada aprovação fica no histórico de segurança'
);
select is(
  (select array_agg(client_id) from public.mcp_grants_list()),
  array[:client_id::uuid], 'a lista mostra a concessão ativa'
);
select is(public.mcp_take_connect_notice(:client_id), 4242::bigint, 'o aviso de conexão devolve o chat de A');
select is(public.mcp_take_connect_notice(:client_id), null::bigint, 'toque duplo não manda o aviso de novo');
select is(public.mcp_take_connect_notice(:other_client), null::bigint, 'sem concessão daquele cliente, nada a avisar');
select results_eq(
  $$select has_grant from public.mcp_authorization_client('autz-a19')$$,
  $$values (true)$$,
  'depois de conceder, o pedido de A mostra a concessão'
);
select is(public.mcp_call_gate(), 'no_grant', 'a sessão do PWA não passa pela porta da função mcp');
reset role;

-- -----------------------------------------------------------------------------
-- Com concessão: lê as 6 tabelas, escreve só lançamentos
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_claude, true) \gset
set local role authenticated;
set constraints all immediate;
select is((select count(*)::int from public.transactions), 3, 'com concessão: lê os lançamentos de A');
select is((select count(*)::int from public.accounts), 1, 'lê as contas');
select ok((select count(*) from public.categories) > 0, 'lê as categorias');
select is((select count(*)::int from public.budgets), 1, 'lê o orçamento');
select is((select count(*)::int from public.category_rules), 1, 'lê as regras de categoria');
select is((select count(*)::int from public.reimbursements), 1, 'lê os reembolsos');
select is((select count(*)::int from public.profiles), 0, 'perfil continua fechado');
select is((select count(*)::int from public.security_events), 0, 'histórico de segurança continua fechado');
select is((select count(*)::int from public.tags), 0, 'tags continuam fechadas');
select throws_ok('select * from public.mcp_grants_list()', '42501', null, 'RPC com require_aal2 recusa o Claude');
select throws_ok($$select * from public.mcp_authorization_client('autz-a19')$$, '42501', null, 'o Claude não consulta os pedidos de autorização');
select throws_ok(format('select public.mcp_take_connect_notice(%L)', :client_id), '42501', null, 'o Claude não dispara o aviso de conexão');
select is(public.mcp_call_gate(), 'ok', 'com concessão: a porta da função mcp abre');

select lives_ok(
  format($$insert into public.transactions (account_id, category_id, amount_cents, occurred_on, description) values (%L, %L, -2500, '2026-12-10', 'Feira')$$, :'acc', :'cat_market'),
  'lança'
);
select lives_ok(format($$update public.transactions set description = 'Café da manhã' where id = %L$$, :'coffee'), 'edita');
select lives_ok(format($$update public.transactions set occurred_on = '2026-12-09' where id = %L$$, :'pix'), 'muda a data da receita que quitou o reembolso');
select throws_ok(
  $$insert into public.accounts (name, kind) values ('Conta do Claude', 'checking')$$,
  '42501', null, 'não cria conta'
);
select throws_ok(
  format($$insert into public.budgets (category_id, month, planned_cents) values (%L, '2027-01-01', 100)$$, :'cat_market'),
  '42501', null, 'não cria orçamento'
);
update public.accounts set name = 'Mexida' where id = :'acc';
update public.categories set name = 'Mexida' where id = :'cat_market';
delete from public.budgets;
delete from public.category_rules;
delete from public.reimbursements;
-- Apagar lançamento só pela mcp_confirm_delete, com o código da prévia.
delete from public.transactions;
reset role;

select is((select settled_on from public.reimbursements where settled_transaction_id = :'pix'), '2026-12-09'::date,
  'o trigger levou a data nova para a quitação');
select is((select description from public.transactions where id = :'coffee'), 'Café da manhã', 'a edição gravou');
select is((select name from public.accounts where id = :'acc'), 'Inter', 'conta não foi alterada');
select is((select name from public.categories where id = :'cat_market'), 'Mercado', 'categoria não foi alterada');
select is((select count(*)::int from public.budgets where user_id = :a_id), 1, 'orçamento não foi apagado');
select is((select count(*)::int from public.category_rules where user_id = :a_id), 1, 'regra não foi apagada');
select is((select count(*)::int from public.reimbursements where user_id = :a_id), 1, 'reembolso não foi apagado');
select is((select count(*)::int from public.transactions where user_id = :a_id), 4, 'DELETE direto do Claude não apaga lançamento');

-- Limite da função mcp: 60 pedidos por minuto por pessoa. A janela é a do now()
-- da transação, então o teste não depende da virada do minuto.
insert into private.rate_limits as r (key, window_start, hits)
values ('mcp_call:' || :a_id, to_timestamp(floor(extract(epoch from now()) / 60) * 60), 60)
on conflict (key, window_start) do update set hits = 60;
select set_config('request.jwt.claims', :a_claude, true) \gset
set local role authenticated;
select is(public.mcp_call_gate(), 'rate_limited', 'o 61º pedido do minuto para no limite');
reset role;

-- -----------------------------------------------------------------------------
-- Isolamento: outro cliente, outra pessoa, aal2 forjado no token do cliente
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_other_client, true) \gset
set local role authenticated;
select is((select count(*)::int from public.transactions), 0, 'outro cliente sem concessão não vê nada');
reset role;

insert into private.mcp_grants (user_id, client_id) values (:b_id, :client_id);
select set_config('request.jwt.claims', :b_claude, true) \gset
set local role authenticated;
select is(
  (select array_agg(id) from public.transactions), array[:'b_tx'::uuid],
  'a concessão de B só mostra os lançamentos de B'
);
select is(public.mcp_preview_delete(:'lunch'), null, 'B não pede prévia do lançamento de A');
reset role;

select set_config('request.jwt.claims', :a_claude_aal2, true) \gset
set local role authenticated;
select throws_ok(format('select public.mcp_grant(%L)', :client_id), '42501', null, 'token de cliente com aal2 também não passa no require_aal2');
select is((select count(*)::int from public.profiles), 0, 'token de cliente com aal2 não lê o perfil');
select is((select count(*)::int from public.telegram_links), 0, 'token de cliente com aal2 não lê o vínculo do Telegram');
select is((select count(*)::int from public.security_events), 0, 'token de cliente com aal2 não lê o histórico de segurança');
reset role;

-- -----------------------------------------------------------------------------
-- Exclusão com prévia de uso único
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_claude, true) \gset
set local role authenticated;
select public.mcp_preview_delete(:'coffee') as coffee_token \gset
select ok(length(:'coffee_token') >= 20, 'a prévia devolve um token');
select is(public.mcp_preview_delete(:'b_tx'), null, 'A não pede prévia do lançamento de B');
select throws_ok(
  format('select public.mcp_confirm_delete(%L, %L)', :'coffee', 'token-errado'),
  '22023', null, 'token errado não exclui'
);
select is(public.mcp_confirm_delete(:'coffee', :'coffee_token'), true, 'token certo exclui');
select is((select count(*)::int from public.transactions where id = :'coffee'), 0, 'o lançamento saiu');
select public.mcp_preview_delete(:'lunch') as lunch_token \gset
reset role;

update private.mcp_delete_previews set previewed_at = now() - interval '6 minutes'
where transaction_id = :'lunch';

select set_config('request.jwt.claims', :a_claude, true) \gset
set local role authenticated;
select throws_ok(
  format('select public.mcp_confirm_delete(%L, %L)', :'lunch', :'lunch_token'),
  '22023', null, 'prévia vencida não exclui'
);
select is((select count(*)::int from public.transactions where id = :'lunch'), 1, 'o lançamento continua lá');
reset role;

-- -----------------------------------------------------------------------------
-- Cortar: para na hora
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :'a_fresh', true) \gset
set local role authenticated;
select is(public.mcp_revoke(:client_id), true, 'A corta o acesso');
select is(public.mcp_revoke(:client_id), false, 'cortar de novo não é erro');
select results_eq(
  $$select has_grant from public.mcp_authorization_client('autz-a19')$$,
  $$values (false)$$,
  'cortado: o pedido volta a mostrar que não há concessão'
);
select is((public.export_my_data() ->> 'format_version')::int >= 11, true, 'exportação na versão 11 ou depois');
select ok(
  (select bool_and(g ? 'revoked_at' and g ->> 'revoked_at' is not null)
   from jsonb_array_elements(public.export_my_data() -> 'connector_grants') g)
  and jsonb_array_length(public.export_my_data() -> 'connector_grants') = 1,
  'a exportação traz a concessão de A, já cortada'
);
select is(
  (select count(*)::int from public.security_events where event = 'oauth_grant_revoked'),
  1, 'o corte fica no histórico de segurança'
);
reset role;

select set_config('request.jwt.claims', :a_claude, true) \gset
set local role authenticated;
select is((select count(*)::int from public.transactions), 0, 'cortado: o Claude não vê mais nada');
select throws_ok(format('select public.mcp_preview_delete(%L)', :'lunch'), '42501', null, 'cortado: não pede prévia');
select is(public.mcp_call_gate(), 'no_grant', 'cortado: a porta da função mcp fecha');
reset role;

select * from finish();
rollback;
