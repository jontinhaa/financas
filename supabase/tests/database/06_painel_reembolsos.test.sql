-- =============================================================================
-- Fatia 6a: reembolsos e teto do orçamento, do jeito que o app chama (papel
-- authenticated com aal2). ADR 0016.
-- =============================================================================
begin;
select plan(32);

\set a_id '''c0000000-0000-4000-8000-0000000000a6'''
\set b_id '''c0000000-0000-4000-8000-0000000000b6'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a6","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-0000000000a6","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000b6","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a6@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b6@exemplo.test');

-- B tem um gasto e uma categoria (para os testes de isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'b_acc', -5000, '2026-12-01', 'Gasto B') returning id as b_tx \gset
select id as b_cat from public.categories where name = 'Mercado' \gset
reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
-- As conferências de valor são adiadas para o fim da transação; aqui o teste
-- inteiro é uma transação só, então elas passam a rodar a cada comando.
set constraints all immediate;

insert into public.accounts (name, kind) values ('Inter', 'checking') returning id as acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -12000, '2026-12-05', 'Almoço') returning id as lunch \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', 5000, '2026-12-07', 'Pix da Ana') returning id as pix \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', 3000, '2026-12-08', 'Pix do Bruno') returning id as pix_small \gset
select id as cat_market from public.categories where name = 'Mercado' \gset
select id as cat_salary from public.categories where name = 'Salário' \gset

-- -----------------------------------------------------------------------------
-- Reembolsos
-- -----------------------------------------------------------------------------
select lives_ok(
  format($$insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (%L, 'Ana', 4000)$$, :'lunch'),
  'A registra que a Ana deve parte do almoço'
);
select lives_ok(
  format($$insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (%L, 'Bruno', 4000)$$, :'lunch'),
  'mais de uma pessoa pode dever o mesmo gasto'
);
select throws_ok(
  format($$insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (%L, 'Caio', 4001)$$, :'lunch'),
  '23514', 'reimbursement_over_expense',
  'a soma dos reembolsos não passa do valor do gasto'
);
select throws_ok(
  format($$insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (%L, 'Ana', 100)$$, :'pix'),
  '23514', 'reimbursement_over_expense',
  'reembolso só nasce de uma saída'
);
select throws_ok(
  format($$insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (%L, '   ', 100)$$, :'lunch'),
  '23514', null,
  'nome em branco é recusado'
);
select throws_ok(
  format($$insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (%L, 'Ana', 0)$$, :'lunch'),
  '23514', null,
  'valor zero é recusado'
);

select id as owed_ana from public.reimbursements where debtor_name = 'Ana' \gset
select id as owed_bruno from public.reimbursements where debtor_name = 'Bruno' \gset

select lives_ok(
  format($$update public.reimbursements set settled_transaction_id = %L where id = %L$$, :'pix', :'owed_ana'),
  'A liga o Pix da Ana ao reembolso'
);
select is(
  (select settled_on from public.reimbursements where id = :'owed_ana'),
  date '2026-12-07',
  'a data da quitação é a do Pix'
);
select throws_ok(
  format($$update public.reimbursements set settled_transaction_id = %L where id = %L$$, :'pix_small', :'owed_bruno'),
  '23514', 'reimbursement_over_income',
  'a quitação não passa do valor da entrada'
);
select throws_ok(
  format($$update public.reimbursements set settled_transaction_id = %L where id = %L$$, :'lunch', :'owed_bruno'),
  '23514', 'reimbursement_over_income',
  'uma saída não quita reembolso'
);

update public.transactions set occurred_on = '2026-12-09' where id = :'pix';
select is(
  (select settled_on from public.reimbursements where id = :'owed_ana'),
  date '2026-12-09',
  'mudar a data do Pix muda a data da quitação'
);

select throws_ok(
  format($$update public.transactions set amount_cents = -7000 where id = %L$$, :'lunch'),
  '23514', 'reimbursement_over_expense',
  'o gasto não diminui para menos que os reembolsos dele'
);
select throws_ok(
  format($$update public.transactions set amount_cents = 3000 where id = %L$$, :'pix'),
  '23514', 'reimbursement_over_income',
  'a entrada não diminui para menos que o que ela quitou'
);

select lives_ok(
  format($$update public.reimbursements set settled_on = '2026-12-10' where id = %L$$, :'owed_bruno'),
  'o Bruno pagou em dinheiro: recebido sem lançamento'
);
select is(
  (select settled_transaction_id from public.reimbursements where id = :'owed_bruno'),
  null,
  'recebido fora do app fica sem lançamento de quitação'
);

delete from public.transactions where id = :'pix';
select is(
  (select row(settled_on, settled_transaction_id)::text from public.reimbursements where id = :'owed_ana'),
  row(null::date, null::uuid)::text,
  'apagar o Pix reabre o reembolso da Ana'
);

select is(
  (select jsonb_array_length(e -> 'reimbursements') from (select public.export_my_data() as e) x),
  2,
  'o export traz os reembolsos'
);

delete from public.transactions where id = :'lunch';
select is(
  (select count(*)::int from public.reimbursements),
  0,
  'apagar o gasto apaga os reembolsos dele'
);

-- Isolamento
select throws_ok(
  format($$insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (%L, 'Ana', 100)$$, :'b_tx'),
  '23503', null,
  'A não cria reembolso sobre o gasto de B'
);

-- -----------------------------------------------------------------------------
-- Teto do orçamento
-- -----------------------------------------------------------------------------
select lives_ok(
  format($$select public.set_budget(%L, '2026-12-01', 80000)$$, :'cat_market'),
  'A define o teto do mercado a partir de dezembro'
);
select lives_ok(
  format($$select public.set_budget(%L, '2026-12-01', 90000)$$, :'cat_market'),
  'definir de novo no mesmo mês troca o valor'
);
select is(
  (select array_agg(planned_cents) from public.budgets where category_id = :'cat_market'),
  array[90000::bigint],
  'fica um teto só por mês e categoria'
);
select throws_ok(
  format($$select public.set_budget(%L, '2026-12-01', 1000)$$, :'cat_salary'),
  'P0002', 'budget_category',
  'categoria de receita não tem teto'
);
select throws_ok(
  format($$select public.set_budget(%L, '2026-12-01', 1000)$$, :'b_cat'),
  'P0002', 'budget_category',
  'A não define teto em categoria de B'
);

-- -----------------------------------------------------------------------------
-- "É o mesmo" leva os reembolsos do manual para o importado
-- -----------------------------------------------------------------------------
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -3000, '2026-12-10', 'Pizza') returning id as manual \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description, source, status)
values (:'acc', -3000, '2026-12-10', 'PIZZARIA DO BAIRRO', 'import', 'pending_review')
returning id as imported \gset
insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents)
values (:'manual', 'Caio', 1500) returning id as owed_caio \gset

select lives_ok(
  format($$select public.merge_manual_duplicate(%L, %L)$$, :'imported', :'manual'),
  'A diz que o manual e o importado são o mesmo'
);
select is(
  (select expense_transaction_id from public.reimbursements where id = :'owed_caio'),
  :'imported'::uuid,
  'o reembolso passa para o importado em vez de sumir com o manual'
);
reset role;

-- -----------------------------------------------------------------------------
-- Isolamento dos reembolsos
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
select is((select count(*)::int from public.reimbursements), 0, 'B não lê os reembolsos de A');
update public.reimbursements set amount_cents = 1;
delete from public.reimbursements;
select throws_ok(
  format($$insert into public.reimbursements (user_id, expense_transaction_id, debtor_name, amount_cents) values (%L, %L, 'Bia', 100)$$, :a_id, :'imported'),
  '42501', null,
  'B não grava reembolso com o user_id de A'
);
reset role;
select is(
  (select amount_cents from public.reimbursements where id = :'owed_caio'),
  1500::bigint,
  'o update e o delete de B não tocam no reembolso de A'
);

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
select throws_ok(
  format($$update public.reimbursements set expense_transaction_id = %L where id = %L$$, :'b_tx', :'owed_caio'),
  '23503', null,
  'A não aponta o reembolso para um gasto de B'
);
reset role;

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from public.budgets),
  0,
  'sem 2FA (aal1) A não lê os tetos'
);
select is(
  (select count(*)::int from public.reimbursements),
  0,
  'sem 2FA (aal1) A não lê os reembolsos'
);
reset role;

select * from finish();
rollback;
