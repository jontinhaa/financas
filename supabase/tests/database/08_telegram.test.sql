-- =============================================================================
-- Fatia 7a: bot do Telegram (ADR 0018). Vínculo por link de uso único,
-- idempotência do webhook e as funções que o bot chama com p_user_id. Só o
-- servidor (service_role) executa, e cada uma só enxerga a pessoa informada.
-- =============================================================================
begin;
select plan(62);

\set a_id '''c0000000-0000-4000-8000-0000000000a8'''
\set b_id '''c0000000-0000-4000-8000-0000000000b8'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a8","role":"authenticated","aal":"aal2"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000b8","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a8@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b8@exemplo.test');

-- -----------------------------------------------------------------------------
-- Permissões
-- -----------------------------------------------------------------------------
select ok(
  not has_function_privilege('authenticated', 'public.telegram_link_chat(bigint, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.telegram_user_for_chat(bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.telegram_unlink_chat(bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.telegram_claim_update(bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_context(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_balance_rows(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_entry(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_review_next(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_create_entry(uuid, uuid, uuid, bigint, date, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_confirm_entry(uuid, uuid, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.bot_undo_entry(uuid, uuid)', 'execute'),
  'ninguém logado executa as funções do bot'
);
select ok(
  not has_function_privilege('anon', 'public.telegram_link_chat(bigint, text)', 'execute')
  and not has_function_privilege('anon', 'public.bot_create_entry(uuid, uuid, uuid, bigint, date, text)', 'execute'),
  'nem o anônimo'
);
select ok(
  has_function_privilege('service_role', 'public.telegram_link_chat(bigint, text)', 'execute')
  and has_function_privilege('service_role', 'public.telegram_user_for_chat(bigint)', 'execute')
  and has_function_privilege('service_role', 'public.telegram_unlink_chat(bigint)', 'execute')
  and has_function_privilege('service_role', 'public.telegram_claim_update(bigint)', 'execute')
  and has_function_privilege('service_role', 'public.bot_context(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.bot_balance_rows(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.bot_entry(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.bot_review_next(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.bot_create_entry(uuid, uuid, uuid, bigint, date, text)', 'execute')
  and has_function_privilege('service_role', 'public.bot_confirm_entry(uuid, uuid, uuid, text)', 'execute')
  and has_function_privilege('service_role', 'public.bot_undo_entry(uuid, uuid)', 'execute'),
  'o servidor (service_role) executa todas'
);
select ok(
  exists (select 1 from cron.job where jobname = 'telegram-updates-retention' and command like '%2 days%'),
  'os update_id guardados somem depois de 2 dias'
);

-- -----------------------------------------------------------------------------
-- Dados: A e B, cada um com uma conta; A com um lançamento manual.
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
select public.create_telegram_link_code() as b_token \gset
reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind, opening_balance_cents)
values ('Inter', 'checking', 10000) returning id as a_acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'a_acc', -5000, '2026-12-01', 'Manual da A') returning id as a_manual \gset
select public.create_telegram_link_code() as a_token \gset
reset role;

select id as a_cat from public.categories where user_id = :a_id and name = 'Alimentação' \gset
select id as b_cat from public.categories where user_id = :b_id and name = 'Alimentação' \gset
select id as a_income_cat from public.categories where user_id = :a_id and kind = 'income' limit 1 \gset

-- -----------------------------------------------------------------------------
-- Token do link
-- -----------------------------------------------------------------------------
select ok(:'a_token' ~ '^[A-Za-z0-9_-]{22}$', 'o token tem 128 bits em base64url (22 caracteres)');
select is(
  (select code_hash from public.telegram_links where user_id = :a_id),
  encode(extensions.digest(:'a_token', 'sha256'), 'hex'),
  'o banco guarda só o hash do token'
);
select ok(
  (select code_expires_at between now() + interval '9 minutes' and now() + interval '11 minutes'
   from public.telegram_links where user_id = :a_id),
  'o link vale 10 minutos'
);

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select throws_ok(
  'select code_hash from public.telegram_links',
  '42501', null,
  'a pessoa não lê o hash'
);
select lives_ok(
  'select user_id, chat_id, linked_at, last_account_id from public.telegram_links',
  'a pessoa lê o próprio vínculo'
);
reset role;

-- -----------------------------------------------------------------------------
-- Vínculo (como o bot chama)
-- -----------------------------------------------------------------------------
set local role service_role;
select is(public.telegram_link_chat(5001, 'AAAAAAAAAAAAAAAAAAAAAA'), 'invalid', 'token que não existe não vincula');
select is(public.telegram_link_chat(5001, 'curto'), 'invalid', 'token fora do formato não vincula');
select is(public.telegram_link_chat(5001, null), 'invalid', 'sem token não vincula');
select is(public.telegram_user_for_chat(5001), null, 'chat sem vínculo não tem dono');
select is(public.telegram_link_chat(5001, :'a_token'), 'linked', 'o token certo vincula o chat');
select is(public.telegram_user_for_chat(5001), :a_id::uuid, 'o chat passa a ser da A');
select is(public.telegram_link_chat(5002, :'a_token'), 'invalid', 'o token vale uma vez só');
select is(public.telegram_link_chat(5001, :'b_token'), 'chat_in_use', 'chat já vinculado não troca de dono');
reset role;

select is(
  (select code_hash from public.telegram_links where user_id = :a_id),
  null,
  'vincular apaga o código'
);

-- Token vencido.
update public.telegram_links set code_expires_at = now() - interval '1 minute' where user_id = :b_id;
set local role service_role;
select is(public.telegram_link_chat(6001, :'b_token'), 'invalid', 'token vencido não vincula');

-- Limite por chat: 10 por hora (só para conter carga).
select is(
  (select count(*) from generate_series(1, 9) g where public.telegram_link_chat(7001, 'x') = 'invalid')::int,
  9,
  'as primeiras tentativas só dizem que o token não vale'
);
select is(public.telegram_link_chat(7001, 'AAAAAAAAAAAAAAAAAAAAAA'), 'invalid', 'a décima ainda é atendida');
select is(public.telegram_link_chat(7001, 'AAAAAAAAAAAAAAAAAAAAAA'), 'rate_limited', 'a décima primeira na mesma hora é barrada');

-- -----------------------------------------------------------------------------
-- Idempotência do webhook
-- -----------------------------------------------------------------------------
select is(public.telegram_claim_update(900001), true, 'o update novo é reivindicado');
select is(public.telegram_claim_update(900001), false, 'o mesmo update reenviado não age de novo');

-- -----------------------------------------------------------------------------
-- O que o bot lê e grava
-- -----------------------------------------------------------------------------
select public.bot_context(:a_id) as ctx \gset
select is(
  (select jsonb_agg(a ->> 'name') from jsonb_array_elements(:'ctx'::jsonb -> 'accounts') a),
  '["Inter"]'::jsonb,
  'o contexto traz só as contas da pessoa'
);
select is((:'ctx'::jsonb ->> 'lastAccountId'), null, 'sem lançamento pelo bot, não há conta de reserva');

select public.bot_create_entry(:a_id, :'a_acc', :'a_cat', -3200, '2026-12-08', 'Almoço') as a_bot \gset
select ok(:'a_bot' <> '', 'a frase vira lançamento');
select is(
  public.bot_create_entry(:a_id, :'b_acc', :'a_cat', -100, '2026-12-08', 'Conta errada'),
  null,
  'a conta de outra pessoa não vale'
);
select public.bot_create_entry(:a_id, :'a_acc', :'b_cat', -900, '2026-12-08', 'Categoria errada') as a_bot2 \gset
reset role;

select is(
  (select row(source, status, category_id is null)::text from public.transactions where id = :'a_bot'),
  row('telegram', 'pending_review', false)::text,
  'entra pendente, com a origem telegram'
);
select is(
  (select category_id from public.transactions where id = :'a_bot2'),
  null,
  'categoria de outra pessoa vira "sem categoria"'
);
select is(
  (select last_account_id from public.telegram_links where user_id = :a_id),
  :'a_acc'::uuid,
  'a conta usada vira a reserva das próximas frases'
);

set local role service_role;
select is(public.bot_entry(:b_id, :'a_bot'), null, 'B não lê o lançamento da A');
select is(public.bot_entry(:a_id, :'a_bot') ->> 'description', 'Almoço', 'A lê o próprio');

select is(public.bot_confirm_entry(:b_id, :'a_bot', null, null), 'missing', 'B não confirma o lançamento da A');
select is(public.bot_confirm_entry(:a_id, :'a_bot', :'b_cat', null), 'invalid_category', 'categoria de outra pessoa é recusada');
select is(
  public.bot_confirm_entry(:a_id, :'a_bot', :'a_income_cat', null),
  'invalid_category',
  'categoria de receita num gasto é recusada'
);
select is(public.bot_confirm_entry(:a_id, :'a_bot', :'a_cat', 'almoco'), 'confirmed', 'A confirma');
select is(public.bot_confirm_entry(:a_id, :'a_bot', :'a_cat', 'almoco'), 'already', 'o toque duplo não muda nada');
reset role;

select is(
  (select row(category_id, hits)::text from public.category_rules where user_id = :a_id and pattern = 'almoco'),
  row(:'a_cat'::uuid, 1)::text,
  'confirmar ensina a regra uma vez'
);

set local role service_role;
select is(public.bot_undo_entry(:b_id, :'a_bot2'), 'missing', 'B não desfaz o lançamento da A');
select is(public.bot_undo_entry(:a_id, :'a_manual'), 'missing', 'o bot não apaga lançamento que não veio dele');
select is(public.bot_undo_entry(:a_id, :'a_bot'), 'missing', 'nem um já confirmado');
select is(public.bot_undo_entry(:a_id, :'a_bot2'), 'deleted', 'desfaz o pendente que veio do bot');

select public.bot_create_entry(:a_id, :'a_acc', null, -1500, '2026-12-02', 'Pendente 1') as p1 \gset
select public.bot_create_entry(:a_id, :'a_acc', null, -2500, '2026-12-03', 'Pendente 2') as p2 \gset
select is(
  public.bot_review_next(:a_id, null) -> 'item' ->> 'id',
  :'p1',
  'a fila começa pelo mais antigo'
);
select is((public.bot_review_next(:a_id, null) ->> 'remaining')::int, 2, 'e diz quantos faltam');
select is(public.bot_review_next(:a_id, :'p1') -> 'item' ->> 'id', :'p2', 'pular leva ao seguinte');
select is(public.bot_review_next(:a_id, :'p2') -> 'item', 'null'::jsonb, 'depois do último, acabou');
select is((public.bot_review_next(:b_id, null) ->> 'remaining')::int, 0, 'a fila da B não vê a da A');
reset role;

-- O que só o app resolve não aparece no bot: pagamento de fatura importado e
-- importado com possível duplicado (mesma conta e valor, até 3 dias).
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind, card_closing_day, card_due_day)
values ('Cartão A', 'credit_card', 1, 10) returning id as a_card \gset
reset role;
insert into public.transactions (user_id, account_id, amount_cents, occurred_on, description, source, status)
values
  (:a_id, :'a_card', 80000, '2026-12-04', 'PAGAMENTO FATURA', 'import', 'pending_review'),
  (:a_id, :'a_acc', -5000, '2026-12-03', 'PIX PADARIA', 'import', 'pending_review');
set local role service_role;
select is(
  (public.bot_review_next(:a_id, null) ->> 'appOnly')::int,
  2,
  'pagamento de fatura e possível duplicado ficam para o app'
);
select is((public.bot_review_next(:a_id, null) ->> 'remaining')::int, 2, 'e não entram na conta do bot');
select is(public.bot_review_next(:a_id, :'p2') -> 'item', 'null'::jsonb, 'nem aparecem na fila do bot');
select is((public.bot_review_next(:b_id, null) ->> 'appOnly')::int, 0, 'a B não vê os da A');

select is(
  (select jsonb_agg(r -> 'amountCents' order by (r ->> 'amountCents')::bigint)
   from jsonb_array_elements(public.bot_balance_rows(:a_id)) r),
  '[-5000, -5000, -3200, -2500, -1500, 80000]'::jsonb,
  'o saldo lê só os lançamentos da pessoa'
);

reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select is(
  public.export_my_data() -> 'telegram_link' ->> 'last_account_id',
  :'a_acc',
  'a exportação (versão 6) leva a conta de reserva do bot'
);
reset role;

set local role service_role;
select is(public.telegram_unlink_chat(5001), true, '/sair desvincula');
select is(public.telegram_user_for_chat(5001), null, 'e o chat volta a não ter dono');
reset role;

select is(
  (select array_agg(event order by created_at, event) from public.security_events
   where user_id = :a_id and event like 'telegram_%'),
  array['telegram_code_created', 'telegram_linked', 'telegram_unlinked'],
  'gerar, vincular e desvincular ficam no histórico de segurança'
);

-- Desvincular pelo app: pela função, com o evento; o DELETE direto não vale.
update public.telegram_links set chat_id = 8001, linked_at = now(), code_hash = null, code_expires_at = null
where user_id = :b_id;
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
select throws_ok(
  'delete from public.telegram_links',
  '42501', null,
  'a pessoa não apaga o vínculo direto na tabela'
);
select is(public.unlink_my_telegram(), true, 'o app desvincula pela função');
select is(public.unlink_my_telegram(), false, 'sem vínculo, não há o que desvincular');
reset role;
select is(
  (select count(*)::int from public.security_events where user_id = :b_id and event = 'telegram_unlinked'),
  1,
  'desvincular pelo app fica no histórico de segurança'
);
select ok(
  not has_function_privilege('anon', 'public.unlink_my_telegram()', 'execute'),
  'o anônimo não desvincula ninguém'
);

select * from finish();
rollback;
