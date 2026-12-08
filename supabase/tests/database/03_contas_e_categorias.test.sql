-- =============================================================================
-- Fatia 3: saldo inicial da conta, árvore de categorias e limites dos
-- lançamentos, do jeito que o app grava (papel authenticated com aal2).
-- =============================================================================
begin;
select plan(17);

\set a_id '''c0000000-0000-4000-8000-0000000000a3'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a3","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-c@exemplo.test');

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;

-- -----------------------------------------------------------------------------
-- Saldo inicial
-- -----------------------------------------------------------------------------
insert into public.accounts (name, kind) values ('Carteira', 'cash') returning id as acc_cash \gset
select is(
  (select opening_balance_cents from public.accounts where id = :'acc_cash'),
  0::bigint,
  'saldo inicial começa em zero'
);

select lives_ok(
  $$insert into public.accounts (name, kind, opening_balance_cents) values ('Banco', 'checking', -12345)$$,
  'conta pode começar no vermelho'
);

select lives_ok(
  format($$update public.accounts set opening_balance_cents = 50000 where id = %L$$, :'acc_cash'),
  'a pessoa corrige o saldo inicial'
);

select throws_ok(
  $$insert into public.accounts (name, kind, opening_balance_cents) values ('Absurda', 'cash', 100000000001)$$,
  '23514', null,
  'saldo inicial acima do teto é recusado'
);

select throws_ok(
  $$insert into public.accounts (name, kind) values ('carteira', 'wallet')$$,
  '23505', null,
  'nome de conta repetido (sem diferenciar maiúsculas) é recusado'
);

-- -----------------------------------------------------------------------------
-- Árvore de categorias
-- -----------------------------------------------------------------------------
select id as cat_food from public.categories where name = 'Alimentação' \gset
select id as cat_market from public.categories where name = 'Mercado' \gset
select id as cat_salary from public.categories where name = 'Salário' \gset

insert into public.categories (name, kind, parent_id) values ('Delivery', 'expense', :'cat_food')
returning id as cat_delivery \gset
select is(
  (select parent_id from public.categories where id = :'cat_delivery'),
  :'cat_food'::uuid,
  'cria subcategoria de gasto'
);

select throws_ok(
  format($$insert into public.categories (name, kind, parent_id) values ('Pizza', 'expense', %L)$$, :'cat_delivery'),
  '23514', 'category_depth',
  'subcategoria de subcategoria é recusada'
);

select throws_ok(
  format($$insert into public.categories (name, kind, parent_id) values ('Bônus', 'income', %L)$$, :'cat_food'),
  '23514', 'category_kind',
  'receita não fica dentro de categoria de gasto'
);

select throws_ok(
  format($$update public.categories set parent_id = %L where id = %L$$, :'cat_market', :'cat_food'),
  '23514', 'category_depth',
  'categoria com subcategorias não vira subcategoria'
);

select throws_ok(
  format($$update public.categories set kind = 'income' where id = %L$$, :'cat_food'),
  '23514', 'category_kind',
  'categoria com subcategorias não muda de tipo'
);

select throws_ok(
  format($$update public.categories set parent_id = %L where id = %L$$, :'cat_salary', :'cat_market'),
  '23514', 'category_kind',
  'mudar de mãe também confere o tipo'
);

select lives_ok(
  format($$update public.categories set parent_id = %L where id = %L$$, :'cat_market', :'cat_delivery'),
  'subcategoria muda de mãe dentro do mesmo tipo'
);

select lives_ok(
  format($$update public.categories set parent_id = null where id = %L$$, :'cat_delivery'),
  'subcategoria volta a ser de primeiro nível'
);

select throws_ok(
  format($$update public.categories set parent_id = %L where id = %L$$, :'cat_food', :'cat_food'),
  '23514', null,
  'categoria não é mãe de si mesma'
);

-- -----------------------------------------------------------------------------
-- Lançamentos e exclusão de conta
-- -----------------------------------------------------------------------------
select throws_ok(
  format($$insert into public.transactions (account_id, amount_cents, occurred_on, description)
           values (%L, 0, '2026-12-08', 'Zero')$$, :'acc_cash'),
  '23514', null,
  'lançamento de valor zero é recusado'
);

insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc_cash', -3200, '2026-12-08', 'Almoço');

select throws_ok(
  format($$delete from public.accounts where id = %L$$, :'acc_cash'),
  '23503', null,
  'conta com lançamentos não é apagada (o app oferece arquivar)'
);

select lives_ok(
  format($$update public.accounts set archived_at = now() where id = %L$$, :'acc_cash'),
  'conta com lançamentos pode ser arquivada'
);

select * from finish();
rollback;
