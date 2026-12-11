-- =============================================================================
-- Fatia 9: ping anti-pausa (ADR 0020).
--
-- O plano Free pausa o projeto depois de 7 dias sem uso. Um workflow do
-- repositório privado chama esta função duas vezes por semana, com a chave
-- publicável. Ela é a ÚNICA função que o anônimo executa: não lê tabela
-- nenhuma e só devolve true. O teste de estrutura (00) aceita só ela.
-- =============================================================================

create function public.keepalive()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select true;
$$;

comment on function public.keepalive() is
  'Ping anti-pausa do plano Free (ADR 0020). Não lê dados; só devolve true.';

revoke execute on function public.keepalive() from public, authenticated;
grant execute on function public.keepalive() to anon;
