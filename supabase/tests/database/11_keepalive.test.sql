-- =============================================================================
-- Fatia 9: ping anti-pausa (ADR 0020). O anônimo chama e recebe só true; a
-- função não pode virar porta para dados.
-- =============================================================================
begin;
select plan(6);

select ok(
  has_function_privilege('anon', 'public.keepalive()', 'execute'),
  'o anônimo chama o keepalive'
);

select ok(
  not has_function_privilege('authenticated', 'public.keepalive()', 'execute'),
  'a pessoa logada não precisa do keepalive'
);

select is(
  (select p.prosecdef from pg_proc p where p.oid = 'public.keepalive()'::regprocedure),
  false,
  'o keepalive roda com os direitos de quem chama (security invoker)'
);

select is(
  (select p.pronargs::int from pg_proc p where p.oid = 'public.keepalive()'::regprocedure),
  0,
  'o keepalive não recebe argumento'
);

-- Trava o corpo: se um dia o keepalive passar a ler tabela, o anônimo ganharia
-- um canal de leitura que o teste de estrutura aceitaria sem reclamar.
select is(
  (select regexp_replace(lower(p.prosrc), '\s+', ' ', 'g') from pg_proc p
    where p.oid = 'public.keepalive()'::regprocedure),
  ' select true; ',
  'o corpo do keepalive continua sendo só select true'
);

set local role anon;
select is(public.keepalive(), true, 'como anônimo, o keepalive devolve true');
reset role;

select * from finish();
rollback;
