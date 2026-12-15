-- =============================================================================
-- Isolamento entre pessoas e exigência de 2FA, simulando os papéis que o
-- PostgREST usa (anon, authenticated com aal1/aal2, service_role).
-- Regra 3 do AGENTS.md: ninguém lê nem altera dado de outra pessoa.
-- =============================================================================
begin;
select plan(41);

-- Duas pessoas fictícias. O trigger cria perfil, categorias e vigias.
\set a_id '''c0000000-0000-4000-8000-0000000000a1'''
\set b_id '''c0000000-0000-4000-8000-0000000000b2'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000b2","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b@exemplo.test');

select is((select count(*)::int from public.profiles where user_id = :a_id), 1, 'conta nova ganha perfil');
select is((select count(*)::int from public.categories where user_id = :a_id), 15, 'conta nova ganha as categorias padrão');
select is((select count(*)::int from public.alert_rules where user_id = :a_id and kind = 'builtin'), 9, 'conta nova ganha os 9 vigias');

-- -----------------------------------------------------------------------------
-- A, com 2FA, cria seus dados
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;

insert into public.accounts (name, kind) values ('Conta A', 'checking') returning id as a_acc \gset
select id as a_cat from public.categories where name = 'Mercado' \gset

select lives_ok(
  format($$insert into public.transactions (account_id, category_id, amount_cents, occurred_on, description)
           values (%L, %L, -1990, '2026-12-01', 'Compra A')$$, :'a_acc', :'a_cat'),
  'A lança na própria conta'
);
select is((select count(*)::int from public.accounts), 1, 'A vê só a própria conta');
select is((select count(*)::int from public.categories), 15, 'A vê só as próprias categorias');

select throws_ok(
  format($$insert into public.accounts (user_id, name, kind) values (%L, 'Invasão', 'cash')$$, :b_id),
  '42501', null,
  'A não escolhe o user_id (coluna fora do GRANT)'
);

select lives_ok(
  $$insert into public.consents (kind, policy_version, granted) values ('privacy_policy', '2026-12-07', true)$$,
  'A registra consentimento'
);
select throws_ok(
  $$update public.consents set granted = false$$,
  '42501', null,
  'consentimento não pode ser alterado (só inclusão)'
);
select throws_ok(
  $$delete from public.consents$$,
  '42501', null,
  'consentimento não pode ser apagado (só inclusão)'
);
select throws_ok(
  format($$insert into public.security_events (user_id, event) values (%L, 'forjado')$$, :a_id),
  '42501', null,
  'ninguém forja evento de segurança'
);

select throws_ok(
  $$insert into public.alert_rules (kind, monitor_key, cadence) values ('builtin', 'falso', 'daily')$$,
  '42501', null,
  'A não cria vigia embutido'
);
delete from public.alert_rules where kind = 'builtin';
select is((select count(*)::int from public.alert_rules where kind = 'builtin'), 9, 'A não apaga vigia embutido');
update public.alert_rules set enabled = false where monitor_key = 'trends';
select is((select enabled from public.alert_rules where monitor_key = 'trends'), false, 'A desliga um vigia');

-- Telegram: o token do link sai uma vez em texto; o hash nunca é legível (ADR 0018).
select matches(public.create_telegram_link_code(), '^[A-Za-z0-9_-]{22}$', 'token do Telegram tem 128 bits em base64url');
select throws_ok($$select code_hash from public.telegram_links$$, '42501', null, 'A não lê o hash do código');
select is((select count(*)::int from public.telegram_links where code_expires_at > now()), 1, 'A vê que há código pendente');

-- Códigos de recuperação
select array_to_string(public.regenerate_recovery_codes(), ',') as a_codes \gset
select is(array_length(string_to_array(:'a_codes', ','), 1), 10, 'gera 10 códigos de recuperação');
select matches(split_part(:'a_codes', ',', 1), '^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$', 'formato XXXX-XXXX-XXXX');
select is(public.recovery_codes_remaining(), 0, 'códigos recém-gerados não valem antes de confirmar');
select is(public.confirm_recovery_codes(), 10, 'confirmar ativa os 10 códigos');
select is(public.recovery_codes_remaining(), 10, '10 códigos disponíveis');
select throws_ok($$select * from public.mfa_recovery_codes$$, '42501', null, 'nem o dono lê os hashes');
select throws_ok(
  format($$select public.consume_recovery_code(%L, 'AAAABBBBCCCC')$$, :a_id),
  '42501', null,
  'o cliente não consome código direto'
);

select ok(
  (public.export_my_data() -> 'accounts' -> 0 ->> 'name') = 'Conta A',
  'A exporta os próprios dados'
);

-- -----------------------------------------------------------------------------
-- A sem 2FA (aal1): nada passa
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal1, true) \gset
select is((select count(*)::int from public.accounts), 0, 'aal1 não lê nada');
select throws_ok(
  $$insert into public.accounts (name, kind) values ('Sem 2FA', 'cash')$$,
  '42501', null,
  'aal1 não escreve nada'
);
select throws_ok($$select public.regenerate_recovery_codes()$$, '42501', null, 'aal1 não gera códigos de recuperação');
select throws_ok($$select public.recovery_codes_remaining()$$, '42501', null, 'aal1 não consulta os códigos');

-- -----------------------------------------------------------------------------
-- B, com 2FA, tenta mexer no que é de A
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :b_aal2, true) \gset
select is((select count(*)::int from public.accounts where id = :'a_acc'), 0, 'B não vê a conta de A');
select is((select count(*)::int from public.transactions), 0, 'B não vê lançamentos de A');
update public.accounts set name = 'Hackeada' where id = :'a_acc';
delete from public.transactions;
select throws_ok(
  format($$insert into public.transactions (account_id, amount_cents, occurred_on, description)
           values (%L, -100, '2026-12-01', 'Na conta de A')$$, :'a_acc'),
  '23503', null,
  'FK composta: B não lança na conta de A'
);
select ok(
  (public.export_my_data() -> 'accounts') = '[]'::jsonb,
  'a exportação de B não traz nada de A'
);

-- -----------------------------------------------------------------------------
-- anon
-- -----------------------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$select * from public.accounts$$, '42501', null, 'anon não lê tabela nenhuma');

-- -----------------------------------------------------------------------------
-- Conferências como superusuário
-- -----------------------------------------------------------------------------
reset role;
select is((select name from public.accounts where id = :'a_acc'), 'Conta A', 'o UPDATE de B não alterou nada');
select is((select count(*)::int from public.transactions where user_id = :a_id), 1, 'o DELETE de B não apagou nada');

-- Servidor consome o código (uma vez só), como a Edge Function mfa-recovery.
set local role service_role;
select public.consume_recovery_code(:a_id, replace(split_part(:'a_codes', ',', 1), '-', '')) as a_code_id \gset
select isnt(:'a_code_id'::text, ''::text, 'código válido funciona uma vez');
select is(
  public.consume_recovery_code(:a_id, replace(split_part(:'a_codes', ',', 1), '-', '')),
  null,
  'o mesmo código não funciona de novo'
);
-- Recuperação que falhou no meio devolve o código; a que deu certo descarta o resto.
select public.release_recovery_code(:a_id, :'a_code_id');
select isnt(
  public.consume_recovery_code(:a_id, replace(split_part(:'a_codes', ',', 1), '-', '')),
  null,
  'código devolvido volta a valer'
);
select public.discard_recovery_codes(:a_id);
select is(
  public.consume_recovery_code(:a_id, replace(split_part(:'a_codes', ',', 2), '-', '')),
  null,
  'depois de uma recuperação, o resto do lote não vale mais'
);
reset role;

-- Excluir a conta apaga tudo (cascade a partir de auth.users).
delete from auth.users where id = :a_id;
select is(
  (select count(*)::int from public.accounts where user_id = :a_id)
  + (select count(*)::int from public.transactions where user_id = :a_id)
  + (select count(*)::int from public.categories where user_id = :a_id)
  + (select count(*)::int from public.consents where user_id = :a_id)
  + (select count(*)::int from public.mfa_recovery_codes where user_id = :a_id)
  + (select count(*)::int from public.security_events where user_id = :a_id)
  + (select count(*)::int from private.rate_limits where key like '%:' || :a_id),
  0,
  'excluir a conta apaga todos os dados da pessoa'
);

select * from finish();
rollback;
