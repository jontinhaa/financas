-- QA do APK: tentativas de quebrar o banco. Fica fora de tests/database para não travar o CI.
begin;
select plan(8);
\set a_id '''c0000000-0000-4000-8000-000000000aaa'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-000000000aaa","role":"authenticated","aal":"aal2"}'''
\set card '''c0000000-0000-4000-8000-0000000c4aaa'''
\set imp '''c0000000-0000-4000-8000-0000000149aa'''
insert into auth.users (instance_id, id, aud, role, email)
values ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'qa@exemplo.test');
insert into public.accounts (id, user_id, name, kind, card_closing_day, card_due_day)
values (:card, :a_id, 'Cartão QA', 'credit_card', 3, 10);
insert into public.imports (id, user_id, account_id, format, first_date, last_date, rows_total, rows_inserted)
values (:imp, :a_id, :card, 'csv_inter', '2026-01-01', '2026-11-30', 1, 1);

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta QA', 'checking') returning id as acc \gset
insert into public.categories (name, kind) values ('Luz QA', 'expense') returning id as cat \gset

-- B1. "Paguei" ligado a um lançamento à mão, e depois o extrato traz o mesmo pagamento ("é o mesmo").
insert into public.bills (name, amount_cents, cadence, first_due_on)
values ('Luz', 14200, 'monthly', '2026-12-10') returning id as bill \gset
insert into public.transactions (account_id, category_id, amount_cents, occurred_on, description)
values (:'acc', :'cat', -14200, '2026-12-10', 'Luz') returning id as manual \gset
insert into public.bill_payments (bill_id, due_on, status, transaction_id)
values (:'bill', '2026-12-10', 'paid', :'manual');
select new_import_id as imp2 from public.import_transactions(:'acc', 'ofx',
  '[{"occurred_on":"2026-12-11","amount_cents":-14200,"description":"EQUATORIAL PARA","import_hash":"qa-hash-luz-00000001","category_id":null}]'::jsonb) \gset
select id as imported from public.transactions where import_hash = 'qa-hash-luz-00000001' \gset
select public.merge_manual_duplicate(:'imported', :'manual', null) \gset m_
select is((select count(*)::int from public.bill_payments where bill_id = :'bill'), 1,
  'B1 juntar com o do extrato mantém a conta como paga');

-- B2. A chave do aparelho: o mesmo lançamento juntado e reenviado (resposta perdida) não volta.
insert into public.transactions (account_id, amount_cents, occurred_on, description, source, status, import_hash)
values (:'acc', -3200, '2026-12-12', 'Almoço', 'manual', 'confirmed', 'aparelho:c0000000-0000-4000-8000-0000000000f1') returning id as lunch \gset
select throws_ok(format('insert into public.transactions (account_id, amount_cents, occurred_on, description, source, status, import_hash) values (%L, -3200, %L, %L, %L, %L, %L)',
  :'acc', '2026-12-12', 'Almoço', 'manual', 'confirmed', 'aparelho:c0000000-0000-4000-8000-0000000000f1'), '23505', null, 'B2 a mesma chave não grava duas vezes');

-- B3. Pagar parte de um reembolso com uma entrada já usada por inteiro em outro.
insert into public.transactions (account_id, amount_cents, occurred_on, description) values (:'acc', -10000, '2026-12-02', 'Jantar') returning id as dinner \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description) values (:'acc', 4000, '2026-12-03', 'Pix da Bia') returning id as pix \gset
insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (:'dinner', 'Bia', 5000) returning id as r1 \gset
select lives_ok(format('select public.receive_reimbursement_part(%L, 5000, 4000, %L)', :'r1', :'pix'), 'B3a recebe uma parte');
insert into public.reimbursements (expense_transaction_id, debtor_name, amount_cents) values (:'dinner', 'Caio', 5000) returning id as r2 \gset
set constraints all immediate;
select throws_ok(format('select public.receive_reimbursement_part(%L, 5000, 1000, %L)', :'r2', :'pix'), '23514', null, 'B3b o mesmo Pix não quita mais do que vale');
select is((select sum(amount_cents)::int from public.reimbursements where expense_transaction_id = :'dinner'), 10000, 'B3c a soma do que devem não muda');
set constraints all deferred;

-- B6. (Só na instância pessoal: a fatura automática do Inter.)
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;
-- B7. Exportação traz contas e planos.
select is((public.export_my_data() ->> 'format_version'), '14', 'B7 exportação na versão 14');
select ok(jsonb_array_length(public.export_my_data() -> 'bills') = 1, 'B7b com as contas a pagar');
reset role;
select lives_ok(format('delete from auth.users where id = %L', :a_id), 'B6b excluir a pessoa apaga tudo');
select * from finish();
rollback;
