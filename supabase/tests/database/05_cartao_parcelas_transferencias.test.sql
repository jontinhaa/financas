-- =============================================================================
-- Fatia 5: cartão, parcelas e transferência (pagamento de fatura), do jeito
-- que o app chama (papel authenticated com aal2). ADR 0015.
-- =============================================================================
begin;
select plan(49);

\set a_id '''c0000000-0000-4000-8000-0000000000a5'''
\set b_id '''c0000000-0000-4000-8000-0000000000b5'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a5","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-0000000000a5","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000b5","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a5@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b5@exemplo.test');

-- B tem uma conta corrente (para os testes de isolamento).
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
reset role;

select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;

-- -----------------------------------------------------------------------------
-- Configuração do cartão
-- -----------------------------------------------------------------------------
select throws_ok(
  $$insert into public.accounts (name, kind) values ('Sem dias', 'credit_card')$$,
  '23514', null,
  'cartão sem fechamento e vencimento é recusado'
);
select throws_ok(
  $$insert into public.accounts (name, kind, card_closing_day, card_due_day) values ('Mesmo dia', 'credit_card', 10, 10)$$,
  '23514', null,
  'fechamento e vencimento no mesmo dia é recusado'
);
select throws_ok(
  $$insert into public.accounts (name, kind, card_closing_day, card_due_day) values ('Dia 32', 'credit_card', 32, 10)$$,
  '23514', null,
  'dia fora de 1 a 31 é recusado'
);
select throws_ok(
  $$insert into public.accounts (name, kind, card_limit_cents) values ('Corrente', 'checking', 100)$$,
  '23514', null,
  'conta comum não tem limite nem dias de cartão'
);

insert into public.accounts (name, kind) values ('Inter', 'checking') returning id as acc \gset
insert into public.accounts (name, kind, card_closing_day, card_due_day, card_limit_cents)
values ('Roxo', 'credit_card', 3, 10, 500000) returning id as card \gset
insert into public.accounts (name, kind) values ('Antiga', 'savings') returning id as old_acc \gset
update public.accounts set archived_at = now() where id = :'old_acc';
select id as cat_shop from public.categories where name = 'Compras' \gset

select lives_ok(
  format($$update public.accounts set card_closing_day = 5, card_due_day = 12 where id = %L$$, :'card'),
  'a pessoa muda o fechamento e o vencimento do cartão'
);

-- -----------------------------------------------------------------------------
-- Compra parcelada
-- -----------------------------------------------------------------------------
select public.create_installment_purchase(
  :'card', 'Geladeira',
  '[{"occurred_on":"2026-12-15","amount_cents":-33334},{"occurred_on":"2027-01-15","amount_cents":-33333},{"occurred_on":"2027-02-15","amount_cents":-33333}]',
  :'cat_shop'
) as grp \gset

select is(
  (select array_agg(row(installment_number, installment_count, amount_cents, occurred_on)::text order by installment_number)
    from public.transactions where installment_group_id = :'grp'),
  array[
    row(1, 3, -33334, date '2026-12-15')::text,
    row(2, 3, -33333, date '2027-01-15')::text,
    row(3, 3, -33333, date '2027-02-15')::text
  ],
  'cria uma parcela por linha, numeradas na ordem, com valor e data do core'
);
select is(
  (select count(*)::int from public.transactions
    where installment_group_id = :'grp' and category_id = :'cat_shop' and description = 'Geladeira'
      and source = 'manual' and status = 'confirmed'),
  3,
  'todas com a mesma categoria e descrição, já confirmadas'
);
select throws_ok(
  format($$select public.create_installment_purchase(%L, 'X', '[{"occurred_on":"2026-12-15","amount_cents":-100},{"occurred_on":"2027-01-15","amount_cents":-100}]')$$, :'acc'),
  'P0002', 'installment_account',
  'parcelado só em conta cartão'
);
select throws_ok(
  format($$select public.create_installment_purchase(%L, 'X', '[{"occurred_on":"2026-12-15","amount_cents":-100}]')$$, :'card'),
  '22023', 'installment_rows',
  'uma parcela só não é parcelado'
);
select throws_ok(
  format($$select public.create_installment_purchase(%L, 'X', '[{"occurred_on":"2026-12-15","amount_cents":-100},{"occurred_on":"2027-01-15","amount_cents":100}]')$$, :'card'),
  '22023', 'installment_rows',
  'parcela positiva é recusada'
);
select throws_ok(
  format(
    $$select public.create_installment_purchase(%L, 'X', %L)$$,
    :'card',
    (select jsonb_agg(jsonb_build_object('occurred_on', '2026-12-15', 'amount_cents', -1)) from generate_series(1, 49))
  ),
  '22023', 'installment_rows',
  'mais de 48 parcelas é recusado'
);
select throws_ok(
  format($$update public.transactions set installment_number = 1 where installment_group_id = %L and installment_number = 2$$, :'grp'),
  '23505', null,
  'o número da parcela é único no grupo'
);
select lives_ok(
  format($$update public.transactions set amount_cents = -35000, category_id = null where installment_group_id = %L and installment_number = 2$$, :'grp'),
  'uma parcela pode ser editada sozinha (IOF, estorno parcial)'
);

-- -----------------------------------------------------------------------------
-- Transferência (pagamento de fatura)
-- -----------------------------------------------------------------------------
select public.create_transfer(:'acc', :'card', 120000, '2026-12-08', 'Pagamento da fatura Roxo') as tr \gset

select is(
  (select array_agg(row(account_id = :'acc', amount_cents, category_id is null, status)::text order by amount_cents)
    from public.transactions where transfer_id = :'tr'),
  array[row(true, -120000, true, 'confirmed')::text, row(false, 120000, true, 'confirmed')::text],
  'cria as duas pernas: sai da conta, entra no cartão, sem categoria'
);
select lives_ok('set constraints all immediate', 'a transferência fecha (duas pernas, soma zero)');
set constraints all deferred;

select throws_ok(
  format($$select public.create_transfer(%L, %L, 100, '2026-12-08', 'X')$$, :'acc', :'acc'),
  '22023', 'transfer_invalid',
  'transferência para a mesma conta é recusada'
);
select throws_ok(
  format($$select public.create_transfer(%L, %L, 0, '2026-12-08', 'X')$$, :'acc', :'card'),
  '22023', 'transfer_invalid',
  'valor zero é recusado'
);
select throws_ok(
  format($$select public.create_transfer(%L, %L, 100, '2026-12-08', 'X')$$, :'old_acc', :'card'),
  'P0002', 'transfer_account',
  'conta arquivada não transfere'
);
select throws_ok(
  format($$select public.create_transfer(%L, %L, 100, '2026-12-08', 'X')$$, :'acc', :'b_acc'),
  'P0002', 'transfer_account',
  'A não transfere para a conta de B'
);

select throws_ok(
  format($q$do $d$ begin
    insert into public.transactions (account_id, amount_cents, occurred_on, description, transfer_id)
    values (%L, -500, '2026-12-08', 'Perna sozinha', gen_random_uuid());
    set constraints all immediate;
  end $d$$q$, :'acc'),
  '23514', 'transfer_unbalanced',
  'perna sozinha gravada direto pela API não fecha a transação'
);
select throws_ok(
  format($q$do $d$ begin
    update public.transactions set amount_cents = -1 where transfer_id = %L and amount_cents < 0;
    set constraints all immediate;
  end $d$$q$, :'tr'),
  '23514', 'transfer_unbalanced',
  'mudar o valor de uma perna sozinha é recusado'
);
select throws_ok(
  format($q$do $d$ begin
    update public.transactions set account_id = %L where transfer_id = %L and amount_cents < 0;
    set constraints all immediate;
  end $d$$q$, :'card', :'tr'),
  '23514', 'transfer_unbalanced',
  'as duas pernas na mesma conta é recusado'
);
select throws_ok(
  format($$update public.transactions set category_id = %L where transfer_id = %L and amount_cents < 0$$, :'cat_shop', :'tr'),
  '23514', null,
  'transferência não tem categoria'
);

select public.create_transfer(:'acc', :'card', 5000, '2026-12-09', 'Outra') as tr2 \gset
delete from public.transactions where transfer_id = :'tr2' and amount_cents < 0;
select is(
  (select count(*)::int from public.transactions where transfer_id = :'tr2'),
  0,
  'excluir uma perna exclui a outra'
);

-- -----------------------------------------------------------------------------
-- "É o mesmo" com perna de transferência e com parcela
-- -----------------------------------------------------------------------------
select new_import_id as imp_acc from public.import_transactions(:'acc', 'ofx',
  jsonb_build_array(jsonb_build_object('occurred_on', '2026-12-08', 'amount_cents', -120000,
    'description', 'PAG FATURA', 'import_hash', repeat('e', 64), 'category_id', :'cat_shop'))) \gset
select id as imported_payment from public.transactions where import_id = :'imp_acc' \gset
select id as manual_leg from public.transactions where transfer_id = :'tr' and amount_cents < 0 \gset

select is(
  public.merge_manual_duplicate(:'imported_payment', :'manual_leg'),
  true,
  'juntar o pagamento importado com a perna manual confirma o importado'
);
select is(
  (select row(transfer_id = :'tr', category_id is null, status)::text
    from public.transactions where id = :'imported_payment'),
  row(true, true, 'confirmed')::text,
  'o importado vira a perna da transferência, sem categoria'
);
select is(
  (select count(*)::int from public.transactions where transfer_id = :'tr'),
  2,
  'a outra perna continua lá (o trigger não apaga o par)'
);
select lives_ok('set constraints all immediate', 'a transferência continua fechando');
set constraints all deferred;

select new_import_id as imp_card from public.import_transactions(:'card', 'ofx',
  jsonb_build_array(jsonb_build_object('occurred_on', '2027-02-15', 'amount_cents', -33333,
    'description', 'LOJA 03/03', 'import_hash', repeat('f', 64)))) \gset
select id as imported_parcel from public.transactions where import_id = :'imp_card' \gset
select id as manual_parcel from public.transactions where installment_group_id = :'grp' and installment_number = 3 \gset

select is(
  public.merge_manual_duplicate(:'imported_parcel', :'manual_parcel'),
  true,
  'fatura em OFX entra na conta cartão, e a parcela importada junta com a manual'
);
select is(
  (select row(installment_group_id = :'grp', installment_number, installment_count, category_id = :'cat_shop')::text
    from public.transactions where id = :'imported_parcel'),
  row(true, 3, 3, true)::text,
  'o importado assume o lugar da parcela 3, com a categoria dela'
);

-- -----------------------------------------------------------------------------
-- Desfazer a importação leva a perna junto, e a outra sai também
-- -----------------------------------------------------------------------------
delete from public.imports where id = :'imp_acc';
select is(
  (select count(*)::int from public.transactions where transfer_id = :'tr'),
  0,
  'desfazer a importação que trouxe a perna apaga a transferência inteira'
);

-- -----------------------------------------------------------------------------
-- Excluir o parcelamento
-- -----------------------------------------------------------------------------
delete from public.transactions where installment_group_id = :'grp';
select is(
  (select count(*)::int from public.transactions where installment_group_id = :'grp'),
  0,
  'excluir o grupo apaga todas as parcelas'
);

select is(
  (select row(
      (e ->> 'format_version')::int >= 3,
      (e -> 'accounts') @> jsonb_build_array(jsonb_build_object('card_closing_day', 5, 'card_due_day', 12, 'card_limit_cents', 500000))
    )::text
   from (select public.export_my_data() as e) x),
  row(true, true)::text,
  'o export (versão 3 ou mais nova) traz os dias e o limite do cartão'
);

-- -----------------------------------------------------------------------------
-- "É pagamento da fatura": entrada importada no cartão vira transferência
-- -----------------------------------------------------------------------------
select new_import_id as imp_pay from public.import_transactions(:'card', 'ofx',
  jsonb_build_array(
    jsonb_build_object('occurred_on', '2026-12-09', 'amount_cents', 80000,
      'description', 'PAGAMENTO RECEBIDO', 'import_hash', repeat('1', 64)),
    jsonb_build_object('occurred_on', '2026-12-09', 'amount_cents', 2500,
      'description', 'ESTORNO', 'import_hash', repeat('2', 64)),
    jsonb_build_object('occurred_on', '2026-12-09', 'amount_cents', -4000,
      'description', 'LOJA', 'import_hash', repeat('3', 64))
  )) \gset
select id as card_pay from public.transactions where import_id = :'imp_pay' and amount_cents = 80000 \gset
select id as card_refund from public.transactions where import_id = :'imp_pay' and amount_cents = 2500 \gset
select id as card_buy from public.transactions where import_id = :'imp_pay' and amount_cents = -4000 \gset
select new_import_id as imp_income from public.import_transactions(:'acc', 'ofx',
  jsonb_build_array(jsonb_build_object('occurred_on', '2026-12-09', 'amount_cents', 300000,
    'description', 'SALARIO', 'import_hash', repeat('4', 64)))) \gset
select id as acc_income from public.transactions where import_id = :'imp_income' \gset

select public.mark_card_payment(:'card_pay', :'acc') as tr_pay \gset
select is(
  (select array_agg(row(account_id = :'acc', amount_cents, source, status, category_id is null)::text order by amount_cents)
    from public.transactions where transfer_id = :'tr_pay'),
  array[
    row(true, -80000, 'manual', 'confirmed', true)::text,
    row(false, 80000, 'import', 'confirmed', true)::text
  ],
  'o pagamento importado vira transferência: entra no cartão e sai da conta escolhida'
);
select lives_ok('set constraints all immediate', 'a transferência do pagamento fecha');
set constraints all deferred;
select throws_ok(
  format($$select public.mark_card_payment(%L, %L)$$, :'card_pay', :'acc'),
  '22023', 'card_payment_mismatch',
  'o mesmo pagamento não vira transferência duas vezes'
);
select throws_ok(
  format($$select public.mark_card_payment(%L, %L)$$, :'card_buy', :'acc'),
  '22023', 'card_payment_mismatch',
  'compra (negativa) não é pagamento'
);
select throws_ok(
  format($$select public.mark_card_payment(%L, %L)$$, :'acc_income', :'card'),
  '22023', 'card_payment_mismatch',
  'entrada em conta comum não é pagamento de fatura'
);
select throws_ok(
  format($$select public.mark_card_payment(%L, %L)$$, :'card_refund', :'card'),
  'P0002', 'transfer_account',
  'o dinheiro não sai do próprio cartão'
);
select throws_ok(
  format($$select public.mark_card_payment(%L, %L)$$, :'card_refund', :'old_acc'),
  'P0002', 'transfer_account',
  'nem de conta arquivada'
);

-- Para os testes de acesso cruzado: uma transferência e um parcelamento de A.
select public.create_transfer(:'acc', :'card', 7000, '2026-12-10', 'Pagamento') as tr3 \gset
select id as a_leg from public.transactions where transfer_id = :'tr3' and amount_cents < 0 \gset
select public.create_installment_purchase(
  :'card', 'Sofá',
  '[{"occurred_on":"2026-12-15","amount_cents":-100},{"occurred_on":"2027-01-15","amount_cents":-100}]'
) as grp2 \gset

-- -----------------------------------------------------------------------------
-- Sem 2FA, nada; B não vê nada de A
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal1, true) \gset
select throws_ok(
  format($$select public.create_transfer(%L, %L, 100, '2026-12-08', 'X')$$, :'acc', :'card'),
  'P0002', 'transfer_account',
  'sem 2FA (aal1), a pessoa não transfere'
);

select set_config('request.jwt.claims', :b_aal2, true) \gset
select throws_ok(
  format($$select public.create_installment_purchase(%L, 'X', '[{"occurred_on":"2026-12-15","amount_cents":-100},{"occurred_on":"2027-01-15","amount_cents":-100}]')$$, :'card'),
  'P0002', 'installment_account',
  'B não parcela no cartão de A'
);
select is(
  (select count(*)::int from public.accounts where card_closing_day is not null),
  0,
  'B não vê o cartão de A'
);

-- B tem um manual e um importado dele, para tentar juntar com os de A.
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'b_acc', 2500, '2026-12-09', 'Manual B') returning id as b_manual \gset
select new_import_id as imp_b from public.import_transactions(:'b_acc', 'ofx',
  jsonb_build_array(jsonb_build_object('occurred_on', '2026-12-10', 'amount_cents', -7000,
    'description', 'IMPORTADO B', 'import_hash', repeat('5', 64)))) \gset
select id as b_imported from public.transactions where import_id = :'imp_b' \gset

select throws_ok(
  format($$select public.merge_manual_duplicate(%L, %L)$$, :'b_imported', :'a_leg'),
  '22023', 'merge_mismatch',
  'B não junta o importado dele com a perna de transferência de A'
);
select throws_ok(
  format($$select public.merge_manual_duplicate(%L, %L)$$, :'card_refund', :'b_manual'),
  '22023', 'merge_mismatch',
  'B não junta o importado de A com o manual dele'
);
select throws_ok(
  format($$select public.mark_card_payment(%L, %L)$$, :'card_refund', :'b_acc'),
  '22023', 'card_payment_mismatch',
  'B não transforma a entrada do cartão de A em pagamento'
);
with d as (
  delete from public.transactions where installment_group_id = :'grp2' returning 1
) select count(*)::int as b_deleted from d \gset
select is(:b_deleted, 0, 'B não exclui as parcelas de A');

-- B grava uma perna com o transfer_id de A. Quando A exclui a dele, o
-- trigger (security definer) apaga o par de A e não toca na linha de B.
insert into public.transactions (account_id, amount_cents, occurred_on, description, transfer_id)
values (:'b_acc', 7000, '2026-12-10', 'Perna B', :'tr3') returning id as b_leg \gset

select set_config('request.jwt.claims', :a_aal2, true) \gset
delete from public.transactions where id = :'a_leg';
select is(
  (select count(*)::int from public.transactions where transfer_id = :'tr3'),
  0,
  'A exclui a perna dele e a outra de A sai junto, mesmo com B usando o mesmo transfer_id'
);

select set_config('request.jwt.claims', :b_aal2, true) \gset
select is(
  (select count(*)::int from public.transactions where id = :'b_leg'),
  1,
  'a linha de B fica: o trigger só mexe nas linhas de quem excluiu'
);
reset role;

select * from finish();
rollback;
