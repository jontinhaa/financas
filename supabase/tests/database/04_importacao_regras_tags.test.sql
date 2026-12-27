-- =============================================================================
-- Fatia 4: importação idempotente, fila de revisão, regras que aprendem, "é o
-- mesmo" e tags, do jeito que o app chama (papel authenticated com aal2).
-- =============================================================================
begin;
select plan(48);

\set a_id '''c0000000-0000-4000-8000-0000000000a4'''
\set b_id '''c0000000-0000-4000-8000-0000000000b4'''
\set a_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000a4","role":"authenticated","aal":"aal2"}'''
\set a_aal1 '''{"sub":"c0000000-0000-4000-8000-0000000000a4","role":"authenticated","aal":"aal1"}'''
\set b_aal2 '''{"sub":"c0000000-0000-4000-8000-0000000000b4","role":"authenticated","aal":"aal2"}'''

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', :a_id, 'authenticated', 'authenticated', 'teste-a4@exemplo.test'),
  ('00000000-0000-0000-0000-000000000000', :b_id, 'authenticated', 'authenticated', 'teste-b4@exemplo.test');

-- -----------------------------------------------------------------------------
-- B tem uma conta e uma tag (para os testes de isolamento)
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :b_aal2, true) \gset
set local role authenticated;
insert into public.accounts (name, kind) values ('Conta B', 'checking') returning id as b_acc \gset
insert into public.tags (name) values ('viagem') returning id as b_tag \gset
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'b_acc', -100, '2026-11-01', 'B') returning id as b_tx \gset
reset role;

-- -----------------------------------------------------------------------------
-- A importa
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal2, true) \gset
set local role authenticated;

insert into public.accounts (name, kind) values ('Inter', 'checking') returning id as acc \gset
insert into public.accounts (name, kind, card_closing_day, card_due_day) values ('Cartão', 'credit_card', 3, 10) returning id as card \gset
select id as cat_market from public.categories where name = 'Mercado' \gset
select id as cat_food from public.categories where name = 'Alimentação' \gset

\set rows '''[{"occurred_on":"2026-11-03","amount_cents":-500,"description":"CAFE","import_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},{"occurred_on":"2026-11-03","amount_cents":-500,"description":"CAFE","import_hash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},{"occurred_on":"2026-11-05","amount_cents":-8990,"description":"MERCADO BOM PRECO","import_hash":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"}]'''

select inserted_count as first_inserted, existing_count as first_existing, new_import_id as imp
from public.import_transactions(:'acc', 'ofx', :rows::jsonb) \gset
select is(:first_inserted, 3, 'primeira importação insere as 3 linhas');
select is(:first_existing, 0, 'e nenhuma já existia');
select is(
  (select count(*)::int from public.transactions
    where import_id = :'imp' and source = 'import' and status = 'pending_review'),
  3,
  'importados chegam como pendentes de revisão, ligados à importação'
);
select is(
  (select row(rows_total, rows_inserted, first_date, last_date)::text from public.imports where id = :'imp'),
  row(3, 3, date '2026-11-03', date '2026-11-05')::text,
  'a importação guarda contagens e período'
);
select lives_ok('set constraints all immediate', 'a FK adiada da importação fecha');
set constraints all deferred;

select inserted_count as again_inserted, existing_count as again_existing, coalesce(new_import_id::text, 'nenhuma') as again_imp
from public.import_transactions(:'acc', 'ofx', :rows::jsonb) \gset
select is(:again_inserted, 0, 'reimportar não insere nada');
select is(:again_existing, 3, 'e conta as 3 como já importadas');
select is(:'again_imp'::text, 'nenhuma'::text, 'reimportar sem novidade não cria registro de importação');
select is((select count(*)::int from public.imports), 1, 'continua uma importação só');

select throws_ok(
  format($$select * from public.import_transactions(%L, 'csv_inter', '[{"occurred_on":"2026-11-06","amount_cents":-1,"description":"X","import_hash":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"}]')$$, :'card'),
  '0A000', 'import_credit_card',
  'extrato de conta não entra no cartão (só fatura em OFX ou CSV, ADR 0051)'
);
select throws_ok(
  format($$select * from public.import_transactions(%L, 'ofx', '[{"occurred_on":"2026-11-06","amount_cents":-1,"description":"X","import_hash":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"}]')$$, :'b_acc'),
  'P0002', 'import_account',
  'A não importa na conta de B'
);
select throws_ok(
  format($$select * from public.import_transactions(%L, 'ofx', '[{"occurred_on":"2026-11-06","amount_cents":-1,"description":"X"}]')$$, :'acc'),
  '22023', 'import_rows',
  'linha sem hash é recusada'
);
select throws_ok(
  format($$select * from public.import_transactions(%L, 'pdf', '[]')$$, :'acc'),
  '22023', 'import_rows',
  'formato desconhecido é recusado'
);
select throws_ok(
  format($$select * from public.import_transactions(%L, 'ofx', '[{"occurred_on":"2026-11-06","amount_cents":-1,"description":"Boa","import_hash":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"},{"occurred_on":"2026-11-06","amount_cents":0,"description":"Zero","import_hash":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}]')$$, :'acc'),
  '23514', null,
  'uma linha ruim recusa a importação inteira'
);
select is(
  (select count(*)::int from public.transactions where description = 'Boa'),
  0,
  'e nada da importação recusada fica no banco'
);

-- -----------------------------------------------------------------------------
-- Revisão e regras
-- -----------------------------------------------------------------------------
select id as tx_market from public.transactions where description = 'MERCADO BOM PRECO' \gset

select is(
  public.confirm_review(jsonb_build_array(
    jsonb_build_object('id', :'tx_market', 'category_id', :'cat_market', 'pattern', 'mercado bom preco')
  )),
  1,
  'confirma um lançamento'
);
select is(
  (select status || ':' || category_id::text from public.transactions where id = :'tx_market'),
  'confirmed:' || :'cat_market',
  'o lançamento fica confirmado com a categoria'
);
select is(
  (select hits from public.category_rules where pattern = 'mercado bom preco' and category_id = :'cat_market'),
  1,
  'a regra é aprendida'
);
select is(
  public.confirm_review(jsonb_build_array(
    jsonb_build_object('id', :'tx_market', 'category_id', :'cat_food', 'pattern', 'mercado bom preco')
  )),
  0,
  'confirmar de novo não mexe no que já foi revisado'
);
select lives_ok(
  format($$select public.learn_category_rules('[{"pattern":"mercado bom preco","category_id":"%s"},{"pattern":"mercado bom preco","category_id":"%s"}]')$$, :'cat_market', :'cat_market'),
  'padrão repetido no mesmo lote não quebra o upsert'
);
select is(
  (select hits from public.category_rules where pattern = 'mercado bom preco'),
  2,
  'mesma categoria soma um uso'
);
select lives_ok(
  format($$select public.learn_category_rules('[{"pattern":"mercado bom preco","category_id":"%s"}]')$$, :'cat_food'),
  'a correção troca a categoria da regra'
);
select is(
  (select hits::text || ':' || category_id::text from public.category_rules where pattern = 'mercado bom preco'),
  '1:' || :'cat_food',
  'a correção vence e o uso recomeça'
);
select public.learn_category_rules(format(
  '[{"pattern":"padaria pao quente","category_id":"%s"},{"pattern":"padaria pao quente","category_id":"%s"}]',
  :'cat_market', :'cat_food'
)::jsonb);
select is(
  (select category_id from public.category_rules where pattern = 'padaria pao quente'),
  :'cat_food'::uuid,
  'mesmo padrão com categorias diferentes no lote: vale o último'
);
select throws_ok(
  format($$select public.learn_category_rules('[{"pattern":"Mercado","category_id":"%s"}]')$$, :'cat_food'),
  '23514', null,
  'padrão fora da forma normalizada é recusado'
);

-- -----------------------------------------------------------------------------
-- "É o mesmo"
-- -----------------------------------------------------------------------------
insert into public.tags (name) values ('padaria') returning id as tag_bakery \gset
insert into public.transactions (account_id, category_id, amount_cents, occurred_on, description)
values (:'acc', :'cat_food', -500, '2026-11-02', 'café') returning id as manual_coffee \gset
select public.set_transaction_tags(:'manual_coffee', array[:'tag_bakery'::uuid]);
select id as imported_coffee from public.transactions where import_hash like 'aaaa%' \gset

select lives_ok(
  format($$select public.merge_manual_duplicate(%L, %L)$$, :'imported_coffee', :'manual_coffee'),
  'junta o manual ao importado'
);
select is(
  (select status || ':' || category_id::text from public.transactions where id = :'imported_coffee'),
  'confirmed:' || :'cat_food',
  'o importado herda a categoria e sai da fila'
);
select is(
  (select array_agg(tag_id) from public.transaction_tags where transaction_id = :'imported_coffee'),
  array[:'tag_bakery'::uuid],
  'e herda as tags'
);
select is(
  (select count(*)::int from public.transactions where id = :'manual_coffee'),
  0,
  'o manual sai'
);
select id as imported_coffee2 from public.transactions where import_hash like 'bbbb%' \gset
select throws_ok(
  format($$select public.merge_manual_duplicate(%L, %L)$$, :'imported_coffee2', :'tx_market'),
  '22023', 'merge_mismatch',
  'não junta lançamentos de valor diferente nem dois importados'
);

-- Sem categoria escolhida e sem a do manual: junta, mas fica na fila.
insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -500, '2026-11-03', 'cafezinho') returning id as manual_plain \gset
select is(
  public.merge_manual_duplicate(:'imported_coffee2', :'manual_plain'),
  false,
  'sem categoria, juntar não confirma'
);
select is(
  (select status || ':' || coalesce(category_id::text, 'nenhuma') from public.transactions where id = :'imported_coffee2'),
  'pending_review:nenhuma',
  'e o importado continua na fila de revisão'
);

-- A categoria escolhida na tela vence a do manual.
insert into public.transactions (account_id, category_id, amount_cents, occurred_on, description)
values (:'acc', :'cat_food', -500, '2026-11-03', 'café de novo') returning id as manual_again \gset
select is(
  public.merge_manual_duplicate(:'imported_coffee2', :'manual_again', :'cat_market'),
  true,
  'com categoria escolhida, juntar confirma'
);
select is(
  (select status || ':' || category_id::text from public.transactions where id = :'imported_coffee2'),
  'confirmed:' || :'cat_market',
  'e vale a categoria escolhida, não a do manual'
);

insert into public.transactions (account_id, amount_cents, occurred_on, description)
values (:'acc', -500, '2026-11-03', 'café 3') returning id as manual_late \gset
select throws_ok(
  format($$select public.merge_manual_duplicate(%L, %L)$$, :'imported_coffee2', :'manual_late'),
  '22023', 'merge_mismatch',
  'importado já revisado não junta com mais nada'
);
delete from public.transactions where id = :'manual_late';

-- -----------------------------------------------------------------------------
-- Tags
-- -----------------------------------------------------------------------------
insert into public.tags (name) values ('trabalho') returning id as tag_work \gset
select lives_ok(
  format($$select public.set_transaction_tags(%L, array[%L, %L]::uuid[])$$, :'tx_market', :'tag_bakery', :'tag_work'),
  'põe duas tags'
);
select public.set_transaction_tags(:'tx_market', array[:'tag_work'::uuid]);
select is(
  (select array_agg(tag_id) from public.transaction_tags where transaction_id = :'tx_market'),
  array[:'tag_work'::uuid],
  'trocar a lista tira a que saiu'
);
select throws_ok(
  format($$select public.set_transaction_tags(%L, array_fill(%L::uuid, array[11]))$$, :'tx_market', :'tag_work'),
  '23514', 'too_many_tags',
  'mais de 10 tags é recusado'
);
select throws_ok(
  format($$select public.set_transaction_tags(%L, array[%L]::uuid[])$$, :'tx_market', :'b_tag'),
  '23503', null,
  'A não usa a tag de B (FK composta)'
);
select throws_ok(
  $$insert into public.tags (name) values ('Trabalho')$$,
  '23505', null,
  'tag repetida (sem diferenciar maiúsculas) é recusada'
);
select throws_ok(
  format($$select public.set_transaction_tags(%L, array[]::uuid[])$$, :'b_tx'),
  'P0002', 'not_found',
  'A não mexe nas tags de lançamento de B'
);

-- -----------------------------------------------------------------------------
-- B tenta mexer no que é de A
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :b_aal2, true) \gset
select throws_ok(
  format($$select public.merge_manual_duplicate(%L, %L)$$, :'imported_coffee2', :'b_tx'),
  '22023', 'merge_mismatch',
  'B não junta lançamento de A com o dele'
);
delete from public.imports where id = :'imp';
select set_config('request.jwt.claims', :a_aal2, true) \gset
select is(
  (select count(*)::int from public.imports where id = :'imp'),
  1,
  'B não desfaz a importação de A'
);

-- -----------------------------------------------------------------------------
-- Exportar meus dados inclui importações, regras e tags
-- -----------------------------------------------------------------------------
select is(
  (select row(
      (e ->> 'format_version')::int >= 3,
      jsonb_array_length(e -> 'imports'),
      jsonb_array_length(e -> 'category_rules') > 0,
      jsonb_array_length(e -> 'tags'),
      jsonb_array_length(e -> 'transaction_tags') > 0
    )::text
   from (select public.export_my_data() as e) x),
  row(true, 1, true, 2, true)::text,
  'o export traz importações, regras, tags e tags dos lançamentos'
);

-- -----------------------------------------------------------------------------
-- Desfazer importação
-- -----------------------------------------------------------------------------
delete from public.imports where id = :'imp';
select is(
  (select count(*)::int from public.transactions where source = 'import'),
  0,
  'desfazer a importação apaga os lançamentos dela'
);

-- -----------------------------------------------------------------------------
-- Sem 2FA, nada; B não vê nada de A
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', :a_aal1, true) \gset
select throws_ok(
  format($$select * from public.import_transactions(%L, 'ofx', '[{"occurred_on":"2026-11-06","amount_cents":-1,"description":"X","import_hash":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"}]')$$, :'acc'),
  'P0002', 'import_account',
  'sem 2FA (aal1), a pessoa não importa'
);

select set_config('request.jwt.claims', :b_aal2, true) \gset
select is(
  (select count(*)::int from public.category_rules) + (select count(*)::int from public.tags where name <> 'viagem'),
  0,
  'B não vê regras nem tags de A'
);
select is(
  (select row(
      jsonb_array_length(e -> 'imports'),
      jsonb_array_length(e -> 'category_rules'),
      jsonb_array_length(e -> 'tags')
    )::text
   from (select public.export_my_data() as e) x),
  row(0, 0, 1)::text,
  'o export de B traz só a tag dele'
);
reset role;

select * from finish();
rollback;
