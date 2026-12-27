-- =============================================================================
-- Contas a pagar (ADR 0048): a conta, o "paguei" de cada vencimento e o
-- reembolso recebido em partes, do jeito que o app chama.
-- =============================================================================
begin;
select plan(30);

\set a_id '''c0000000-0000-4000-8000-000000000a20'''
\set b_id '''c0000000-0000-4000-8000-000000000b20'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000a20","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-000000000a20","role":"authenticated","aal":"aal1"}'''
\set a_oauth '''{"sub":"c0000000-0000-4000-8000-000000000a20","role":"authenticated","aal":"aal2","client_id":"c0000000-0000-4000-8000-00000000c120"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000b20","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a20@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b20@exemplo.test');

-- B tem conta, gasto e uma conta a pagar (para os testes de isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'b_acc', -5000, '2026-12-01', 'Gasto B') returning id as b_tx \gset
insert into public.bills (name, amount_cents, cadence, first_due_on)
values ('Aluguel B', 90000, 'monthly', '2026-12-05') returning id as b_bill \gset
insert into public.bill_payments (bill_id, due_on, status) values (:'b_bill', '2026-12-05', 'paid');
reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
set constraints all immediate;
insert into public.accounts (name, kind) values ('Inter', 'checking') returning id as acc \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -14200, '2026-12-08', 'EQUATORIAL') returning id as light \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -10000, '2026-12-02', 'Jantar') returning id as dinner \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', 4000, '2026-12-03', 'Pix da Bia') returning id as pix \gset

-- -----------------------------------------------------------------------------
-- A conta
-- -----------------------------------------------------------------------------
select lives_ok(
  format($$insert into public.bills (id, name, amount_cents, varies, cadence, first_due_on, account_id, series_key)
    values ('d0000000-0000-4000-8000-000000000201', 'Luz', 15000, true, 'monthly', '2026-12-10', %L, repeat('a', 64))$$, :'acc'),
  'A cadastra uma conta que varia'
);
select is(
  (select user_id from public.bills where id = 'd0000000-0000-4000-8000-000000000201'),
  :a_id::uuid, 'e ela é dela'
);
select lives_ok(
  $$insert into public.bills (id, name, amount_cents, cadence, first_due_on)
    values ('d0000000-0000-4000-8000-000000000201', 'Luz de casa', 16000, 'monthly', '2026-12-11')
    on conflict (id) do update set id = excluded.id, name = excluded.name, amount_cents = excluded.amount_cents,
      cadence = excluded.cadence, first_due_on = excluded.first_due_on$$,
  'gravar de novo troca a mesma conta'
);
select is(
  (select name || ' ' || amount_cents from public.bills where id = 'd0000000-0000-4000-8000-000000000201'),
  'Luz de casa 16000', 'com os valores novos'
);
select throws_ok(
  $$insert into public.bills (name, amount_cents, cadence, first_due_on) values ('  ', 100, 'monthly', '2026-12-10')$$,
  '23514', null, 'nome vazio é recusado'
);
select throws_ok(
  $$insert into public.bills (name, amount_cents, cadence, first_due_on) values ('x', 0, 'monthly', '2026-12-10')$$,
  '23514', null, 'valor zero é recusado'
);
select throws_ok(
  $$insert into public.bills (name, amount_cents, cadence, first_due_on) values ('x', 100, 'weekly', '2026-12-10')$$,
  '23514', null, 'repetição desconhecida é recusada'
);
select throws_ok(
  $$insert into public.bills (name, amount_cents, cadence, first_due_on, ends_on) values ('x', 100, 'monthly', '2026-12-10', '2026-12-01')$$,
  '23514', null, 'o fim não vem antes do começo'
);
select throws_ok(
  $$insert into public.bills (name, amount_cents, cadence, first_due_on, series_key) values ('x', 100, 'monthly', '2026-12-10', 'pix fulano')$$,
  '23514', null, 'a chave é só o hash, nunca o texto'
);
select throws_ok(
  format($$insert into public.bills (name, amount_cents, cadence, first_due_on, account_id) values ('x', 100, 'monthly', '2026-12-10', %L)$$, :'b_acc'),
  '23503', null, 'conta de B cai no FK composto'
);
select throws_ok(
  $$insert into public.bills (name, amount_cents, cadence, first_due_on, user_id) values ('x', 100, 'monthly', '2026-12-10', gen_random_uuid())$$,
  '42501', null, 'o dono não entra no insert'
);

-- -----------------------------------------------------------------------------
-- Paguei, ou neste mês não tem
-- -----------------------------------------------------------------------------
select lives_ok(
  format($$insert into public.bill_payments (bill_id, due_on, status, transaction_id)
    values ('d0000000-0000-4000-8000-000000000201', '2026-12-11', 'paid', %L)$$, :'light'),
  'A marca como paga, com o lançamento'
);
select throws_ok(
  $$insert into public.bill_payments (bill_id, due_on, status) values ('d0000000-0000-4000-8000-000000000201', '2026-12-11', 'paid')$$,
  '23505', null, 'um vencimento tem uma resposta só'
);
select lives_ok(
  $$insert into public.bill_payments (bill_id, due_on, status) values ('d0000000-0000-4000-8000-000000000201', '2027-01-11', 'skipped')$$,
  'neste mês não tem'
);
select throws_ok(
  format($$insert into public.bill_payments (bill_id, due_on, status, transaction_id)
    values ('d0000000-0000-4000-8000-000000000201', '2027-02-11', 'skipped', %L)$$, :'light'),
  '23514', null, 'pulado não tem lançamento'
);
select throws_ok(
  format($$insert into public.bill_payments (bill_id, due_on, status) values (%L, '2027-01-05', 'paid')$$, :'b_bill'),
  '23503', null, 'marcar a conta de B cai no FK composto'
);
select throws_ok(
  format($$insert into public.bill_payments (bill_id, due_on, status, transaction_id)
    values ('d0000000-0000-4000-8000-000000000201', '2027-02-11', 'paid', %L)$$, :'b_tx'),
  '23503', null, 'e pagar com lançamento de B também'
);
delete from public.transactions where id = :'light';
select is(
  (select count(*)::int from public.bill_payments where due_on = '2026-12-11' and bill_id = 'd0000000-0000-4000-8000-000000000201'),
  0, 'apagado o lançamento, o vencimento volta a aparecer'
);

-- -----------------------------------------------------------------------------
-- Recebi uma parte
-- -----------------------------------------------------------------------------
insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents)
values (:'dinner', 'Bia', 10000) returning id as owed \gset
select lives_ok(
  format($$select public.receive_reimbursement_part(%L, 10000, 4000, %L, null)$$, :'owed', :'pix'),
  'a Bia pagou uma parte por Pix'
);
select results_eq(
  $$select amount_cents, settled_on from public.reimbursements order by amount_cents$$,
  $$values (4000::bigint, date '2026-12-03'), (6000::bigint, null::date)$$,
  'a parte ficou quitada na data do Pix e o resto segue em aberto'
);
select throws_ok(
  format($$select public.receive_reimbursement_part(%L, 10000, 4000, null, '2026-12-04')$$, :'owed'),
  'P0002', null, 'repetir o mesmo pedido não desconta de novo'
);
select throws_ok(
  format($$select public.receive_reimbursement_part(%L, 6000, 6000, null, '2026-12-04')$$, :'owed'),
  '22023', null, 'o valor inteiro é a baixa comum'
);
select throws_ok(
  format($$select public.receive_reimbursement_part(%L, 6000, 1000, null, null)$$, :'owed'),
  '22023', null, 'sem dizer por onde veio, não vale'
);
select throws_ok(
  format($$select public.receive_reimbursement_part(%L, 6000, 1000, %L, null)$$, :'owed', :'pix'),
  '23514', 'reimbursement_over_income', 'o Pix não paga mais do que vale'
);

-- -----------------------------------------------------------------------------
-- Isolamento, 2FA e exportação
-- -----------------------------------------------------------------------------
select is((select count(*)::int from public.bills), 1, 'A só vê a própria conta');
delete from public.bill_payments where bill_id = :'b_bill';
update public.bills set name = 'invadida' where id = :'b_bill';
select ok(
  (select jsonb_array_length(e -> 'bills') = 1 and jsonb_array_length(e -> 'bill_payments') = 1
     and (e ->> 'format_version')::int >= 13
   from (select public.export_my_data() as e) x),
  'a exportação leva contas e pagamentos'
);
reset role;
select is(
  (select b.name || ' ' || count(p.*) from public.bills b join public.bill_payments p on p.bill_id = b.id
   where b.id = :'b_bill' group by b.name),
  'Aluguel B 1', 'e não mexe na de B'
);

select set_config('request.jwt.claims', :a_aal1, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from public.bills) + (select count(*)::int from public.bill_payments),
  0, 'sem 2FA não lê nada'
);
reset role;
select set_config('request.jwt.claims', :a_oauth, true) \gset
set local role authenticated;
select is(
  (select count(*)::int from public.bills) + (select count(*)::int from public.bill_payments),
  0, 'conector de fora também não'
);
reset role;

delete from auth.users where id = :a_id;
select is(
  (select count(*)::int from public.bills) + (select count(*)::int from public.bill_payments),
  2, 'conta excluída leva tudo dela e nada dos outros'
);

select * from finish();
rollback;
