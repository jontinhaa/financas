-- =============================================================================
-- Fatia 19: MCP remoto, o Finanças como conector do Claude (ADR 0030).
--
-- O token OAuth que o Supabase emite para o Claude sai aal1 (prova da etapa 0),
-- então nenhuma tabela abre para ele por padrão. Este arquivo cria:
--   1. a concessão própria (private.mcp_grants), gravada só com aal2 e TOTP
--      recente, e as RPCs para conceder, cortar e listar;
--   2. o portão private.mcp_gate(), que aceita o token do Claude só quando há
--      concessão ativa, e o põe nas 6 tabelas que o MCP usa;
--   3. o require_aal2() recusando qualquer token de cliente OAuth, o que fecha
--      todas as outras RPCs;
--   4. a prévia de exclusão com token de uso único (5 minutos);
--   5. a porta de entrada da função mcp (concessão + 60 pedidos por minuto) e o
--      aviso de conexão pelo Telegram, um por aprovação;
--   6. as concessões na exportação de dados (versão 11).
--
-- Por que portão e não hook promovendo aal2: o hook forjaria o claim em que
-- todas as políticas confiam e abriria as tabelas de 2FA e recuperação.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Concessões
-- Uma linha por (pessoa, cliente OAuth). Aprovar de novo reativa a mesma linha.
-- Sem FK para auth.oauth_clients: a tabela é do Auth e pode mudar de forma.
-- -----------------------------------------------------------------------------
create table private.mcp_grants (
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id uuid not null,
  approved_at timestamptz not null default now(),
  revoked_at timestamptz,
  -- Quando o aviso de conexão saiu pelo Telegram (um por aprovação).
  notified_at timestamptz,
  primary key (user_id, client_id),
  check (revoked_at is null or revoked_at >= approved_at)
);

-- Portão das políticas: sem client_id no token, vale o aal2 de sempre; com
-- client_id, vale a concessão ativa daquela pessoa para aquele cliente.
-- Comparação em texto para um client_id malformado não quebrar a consulta.
-- Usado como (select private.mcp_gate()) para rodar uma vez por consulta.
create function private.mcp_gate()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claims jsonb := auth.jwt();
  v_client text := v_claims ->> 'client_id';
begin
  if v_client is null then
    return coalesce(v_claims ->> 'aal', '') = 'aal2';
  end if;
  return exists (
    select 1 from private.mcp_grants g
    where g.user_id = auth.uid()
      and g.client_id::text = v_client
      and g.revoked_at is null
  );
end;
$$;

grant execute on function private.mcp_gate() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. require_aal2 recusa token de cliente OAuth
-- Todas as RPCs do app chamam esta função; o Claude fica de fora de todas.
-- -----------------------------------------------------------------------------
create or replace function private.require_aal2()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null
    or (auth.jwt() ->> 'aal') is distinct from 'aal2'
    or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'exige login com 2FA' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPCs da concessão (chamadas pelo PWA, nunca pelo Claude)
-- -----------------------------------------------------------------------------

-- Aprova o cliente para a pessoa logada. Exige aal2 e TOTP de até 5 minutos:
-- quem só tem a senha, ou uma sessão aberta há horas, não aprova.
create function public.mcp_grant(p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_amr jsonb := auth.jwt() -> 'amr';
  v_totp_at bigint;
begin
  select max((e ->> 'timestamp')::bigint) into v_totp_at
  from jsonb_array_elements(case when jsonb_typeof(v_amr) = 'array' then v_amr else '[]'::jsonb end) e
  where jsonb_typeof(e) = 'object' and e ->> 'method' = 'totp';

  -- 28000 (e não 42501) para o PWA distinguir "falta TOTP recente" de "sem
  -- 2FA": a tela pede o código e tenta de novo, em vez de mandar para o login.
  if v_totp_at is null or extract(epoch from now()) - v_totp_at > 300 then
    raise exception 'confirme o código do 2FA de novo' using errcode = '28000';
  end if;

  if not private.rate_limit_hit('mcp_grant:' || v_user_id, 10, interval '1 hour') then
    raise exception 'muitas tentativas; espere um pouco' using errcode = '54000';
  end if;

  if not exists (
    select 1 from auth.oauth_clients c
    where c.id = p_client_id and c.deleted_at is null and c.client_type = 'confidential'
  ) then
    raise exception 'app desconhecido' using errcode = 'P0002';
  end if;

  insert into private.mcp_grants as g (user_id, client_id, approved_at, revoked_at, notified_at)
  values (v_user_id, p_client_id, now(), null, null)
  on conflict (user_id, client_id)
    do update set approved_at = now(), revoked_at = null, notified_at = null;

  perform private.log_security_event('oauth_grant_approved', jsonb_build_object('client_id', p_client_id));
end;
$$;

-- Corta o acesso na hora: o próximo pedido do Claude já não passa no portão.
-- Devolve false se não havia concessão ativa (cortar de novo não é erro).
create function public.mcp_revoke(p_client_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
begin
  update private.mcp_grants
  set revoked_at = now()
  where user_id = v_user_id and client_id = p_client_id and revoked_at is null;

  if not found then
    return false;
  end if;

  perform private.log_security_event('oauth_grant_revoked', jsonb_build_object('client_id', p_client_id));
  return true;
end;
$$;

-- Concessões ativas da pessoa, para Ajustes › Apps conectados.
create function public.mcp_grants_list()
returns table (client_id uuid, approved_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
begin
  return query
    select g.client_id, g.approved_at
    from private.mcp_grants g
    where g.user_id = v_user_id and g.revoked_at is null
    order by g.approved_at desc;
end;
$$;

-- Qual app pediu uma autorização da própria pessoa e se ele já tem concessão
-- ativa. Serve à tela de consentimento quando o Auth aprova sozinho (ele lembra
-- o consentimento e devolve só o redirect_url, sem dizer o cliente): sem
-- concessão nossa, a tela pede a aprovação de novo antes de devolver o código,
-- senão o Claude receberia um token barrado no portão e pediria outra
-- autorização, em laço. Zero linhas = pedido de outra pessoa, vencido ou inexistente.
create function public.mcp_authorization_client(p_authorization_id text)
returns table (client_id uuid, has_grant boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
begin
  if p_authorization_id is null or length(p_authorization_id) > 255 then
    return;
  end if;
  return query
    select a.client_id,
      exists (
        select 1 from private.mcp_grants g
        where g.user_id = v_user_id and g.client_id = a.client_id and g.revoked_at is null
      )
    from auth.oauth_authorizations a
    where a.authorization_id = p_authorization_id and a.user_id = v_user_id
    limit 1;
end;
$$;

-- Aviso de conexão pelo Telegram (chamado pela função mcp, com o token do PWA,
-- logo depois de aprovar). Devolve o chat da pessoa uma vez só por aprovação
-- dos últimos 10 minutos: toque duplo ou nova tentativa não manda dois avisos.
-- null = nada a avisar (já avisou, concessão velha) ou Telegram não vinculado.
create function public.mcp_take_connect_notice(p_client_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_chat_id bigint;
begin
  update private.mcp_grants
  set notified_at = now()
  where user_id = v_user_id
    and client_id = p_client_id
    and revoked_at is null
    and notified_at is null
    and approved_at >= now() - interval '10 minutes';

  if not found then
    return null;
  end if;

  select l.chat_id into v_chat_id from public.telegram_links l where l.user_id = v_user_id;
  return v_chat_id;
end;
$$;

grant execute on function public.mcp_grant(uuid) to authenticated;
grant execute on function public.mcp_revoke(uuid) to authenticated;
grant execute on function public.mcp_grants_list() to authenticated;
grant execute on function public.mcp_authorization_client(text) to authenticated;
grant execute on function public.mcp_take_connect_notice(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Porta de entrada da função mcp: a cada pedido do Claude, confere a concessão
-- e conta no limite de 60 pedidos por minuto por pessoa. Só aceita token de
-- cliente OAuth: a sessão do PWA não tem o que fazer aqui.
-- 'ok', 'no_grant' (sem concessão ativa) ou 'rate_limited'.
-- -----------------------------------------------------------------------------
create function public.mcp_call_gate()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'exige login' using errcode = '42501';
  end if;

  if (auth.jwt() ->> 'client_id') is null or not private.mcp_gate() then
    return 'no_grant';
  end if;

  if not private.rate_limit_hit('mcp_call:' || v_user_id, 60, interval '1 minute') then
    return 'rate_limited';
  end if;

  return 'ok';
end;
$$;

grant execute on function public.mcp_call_gate() to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Portão nas 6 tabelas do MCP
-- O restrictive "exige aal2" (for all) de cada uma é trocado por políticas por
-- comando. Leitura entra no portão em todas; escrita só em transactions (o MCP
-- lança, edita e exclui) e no update de reimbursements (o trigger
-- sync_reimbursement_settlement_date, que não é security definer, atualiza a
-- data da quitação quando o Claude muda a data de um lançamento). O resto da
-- escrita continua exigindo aal2 de sessão comum.
-- -----------------------------------------------------------------------------
-- Apagar lançamento fica fora do portão: o Claude só exclui pela
-- mcp_confirm_delete (security definer, com o código da prévia). Sem isso, quem
-- tivesse o token apagaria tudo num DELETE direto no PostgREST.
do $$
declare
  t text;
  v_strict constant text :=
    '(select auth.jwt() ->> ''aal'') = ''aal2'' and (select auth.jwt() ->> ''client_id'') is null';
begin
  drop policy "transactions: exige aal2" on public.transactions;
  create policy "transactions: lê com aal2 ou conector"
    on public.transactions as restrictive for select to authenticated
    using ((select private.mcp_gate()));
  create policy "transactions: cria com aal2 ou conector"
    on public.transactions as restrictive for insert to authenticated
    with check ((select private.mcp_gate()));
  create policy "transactions: altera com aal2 ou conector"
    on public.transactions as restrictive for update to authenticated
    using ((select private.mcp_gate())) with check ((select private.mcp_gate()));
  execute format(
    'create policy %I on public.transactions as restrictive for delete to authenticated using (%s)',
    'transactions: apaga só com aal2', v_strict
  );

  foreach t in array array['accounts', 'categories', 'category_rules', 'budgets', 'reimbursements'] loop
    execute format('drop policy %I on public.%I', t || ': exige aal2', t);

    execute format(
      'create policy %I on public.%I as restrictive for select to authenticated using ((select private.mcp_gate()))',
      t || ': lê com aal2 ou conector', t
    );
    execute format(
      'create policy %I on public.%I as restrictive for insert to authenticated with check (%s)',
      t || ': cria só com aal2', t, v_strict
    );
    execute format(
      'create policy %I on public.%I as restrictive for delete to authenticated using (%s)',
      t || ': apaga só com aal2', t, v_strict
    );

    if t = 'reimbursements' then
      execute format(
        'create policy %I on public.%I as restrictive for update to authenticated using ((select private.mcp_gate())) with check ((select private.mcp_gate()))',
        t || ': altera com aal2 ou conector', t
      );
    else
      execute format(
        'create policy %I on public.%I as restrictive for update to authenticated using (%s) with check (%s)',
        t || ': altera só com aal2', t, v_strict, v_strict
      );
    end if;
  end loop;
end;
$$;

-- As outras tabelas de public também recusam token de cliente OAuth. Hoje ele
-- sai aal1 e já não passaria, mas se um dia o Supabase emitir o token do
-- cliente em aal2, nada além das 6 tabelas se abre. O 00_estrutura exige isso
-- de toda tabela nova.
do $$
declare
  p record;
  v_strict constant text :=
    '(select auth.jwt() ->> ''aal'') = ''aal2'' and (select auth.jwt() ->> ''client_id'') is null';
begin
  for p in
    select tablename, policyname, with_check is not null as has_check
    from pg_policies
    where schemaname = 'public'
      and permissive = 'RESTRICTIVE'
      and policyname = tablename || ': exige aal2'
  loop
    if p.has_check then
      execute format('alter policy %I on public.%I using (%s) with check (%s)',
        p.policyname, p.tablename, v_strict, v_strict);
    else
      execute format('alter policy %I on public.%I using (%s)',
        p.policyname, p.tablename, v_strict);
    end if;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Prévia de exclusão com token de uso único
-- No remoto não há memória entre chamadas, então a prévia fica no banco. Só o
-- hash do token é guardado; ele vale 5 minutos e some ao ser usado.
-- -----------------------------------------------------------------------------
create table private.mcp_delete_previews (
  user_id uuid not null,
  transaction_id uuid not null,
  token_hash text not null,
  previewed_at timestamptz not null default now(),
  primary key (user_id, transaction_id),
  foreign key (transaction_id, user_id)
    references public.transactions (id, user_id) on delete cascade
);

-- Gera o token da prévia. Devolve null se o lançamento não é da pessoa.
create function public.mcp_preview_delete(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_token text;
begin
  if v_user_id is null or not private.mcp_gate() then
    raise exception 'exige login com 2FA ou conector aprovado' using errcode = '42501';
  end if;

  if not private.rate_limit_hit('mcp_preview_delete:' || v_user_id, 30, interval '1 minute') then
    raise exception 'muitas tentativas; espere um pouco' using errcode = '54000';
  end if;

  delete from private.mcp_delete_previews
  where user_id = v_user_id and previewed_at < now() - interval '5 minutes';

  if not exists (select 1 from public.transactions t where t.id = p_id and t.user_id = v_user_id) then
    return null;
  end if;

  v_token := rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');

  insert into private.mcp_delete_previews as p (user_id, transaction_id, token_hash, previewed_at)
  values (v_user_id, p_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), now())
  on conflict (user_id, transaction_id)
    do update set token_hash = excluded.token_hash, previewed_at = excluded.previewed_at;

  return v_token;
end;
$$;

-- Consome a prévia e exclui o lançamento na mesma transação. Token errado ou
-- vencido não exclui nada; a outra perna de uma transferência sai pelo trigger.
create function public.mcp_confirm_delete(p_id uuid, p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or not private.mcp_gate() then
    raise exception 'exige login com 2FA ou conector aprovado' using errcode = '42501';
  end if;

  if p_token is null or length(p_token) > 64 then
    raise exception 'confirmação inválida ou vencida; peça a prévia de novo' using errcode = '22023';
  end if;

  delete from private.mcp_delete_previews
  where user_id = v_user_id
    and transaction_id = p_id
    and token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and previewed_at >= now() - interval '5 minutes';

  if not found then
    raise exception 'confirmação inválida ou vencida; peça a prévia de novo' using errcode = '22023';
  end if;

  delete from public.transactions where id = p_id and user_id = v_user_id;
  return found;
end;
$$;

grant execute on function public.mcp_preview_delete(uuid) to authenticated;
grant execute on function public.mcp_confirm_delete(uuid, text) to authenticated;

-- Prévia que ninguém confirmou some em até 10 minutos (vale 5, a limpeza roda
-- a cada 5), mesmo sem outra prévia da pessoa: é o prazo da política.
select cron.schedule(
  'mcp-delete-previews-retention',
  '*/5 * * * *',
  $$delete from private.mcp_delete_previews where previewed_at < now() - interval '5 minutes'$$
);

-- -----------------------------------------------------------------------------
-- 6. Exportação (versão 11): as concessões do conector, inclusive as cortadas
-- (LGPD, direito de acesso). As prévias de exclusão vivem 5 minutos e não
-- entram. private.mcp_grants não é legível pelo authenticated, então a lista
-- sai por uma função security definer presa ao auth.uid().
-- -----------------------------------------------------------------------------
create function private.mcp_grants_export()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'client_id', g.client_id,
        'approved_at', g.approved_at,
        'revoked_at', g.revoked_at,
        'notified_at', g.notified_at
      )
      order by g.approved_at
    ),
    '[]'::jsonb
  )
  from private.mcp_grants g
  where g.user_id = auth.uid();
$$;

grant execute on function private.mcp_grants_export() to authenticated;

create or replace function public.export_my_data()
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform private.require_aal2();

  select jsonb_build_object(
    'exported_at', now(),
    'format_version', 11,
    'profile', (select to_jsonb(p) from public.profiles p),
    'consents', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.consents c), '[]'),
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from public.accounts a), '[]'),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.categories c), '[]'),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) order by t.occurred_on, t.created_at) from public.transactions t), '[]'),
    'imports', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at) from public.imports i), '[]'),
    'category_rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.category_rules r), '[]'),
    'tags', coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at) from public.tags g), '[]'),
    'transaction_tags', coalesce((select jsonb_agg(to_jsonb(tt) order by tt.created_at) from public.transaction_tags tt), '[]'),
    'budgets', coalesce((select jsonb_agg(to_jsonb(b) order by b.month) from public.budgets b), '[]'),
    'reimbursements', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.reimbursements r), '[]'),
    'wishes', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at) from public.wishes w), '[]'),
    'recurring_series', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at) from public.recurring_series s), '[]'),
    'goals', coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at) from public.goals g), '[]'),
    'goal_allocations', coalesce((select jsonb_agg(to_jsonb(ga) order by ga.month) from public.goal_allocations ga), '[]'),
    'alert_rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.alert_rules r), '[]'),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from public.alerts a), '[]'),
    'telegram_link', (
      select jsonb_build_object(
        'chat_id', l.chat_id,
        'linked_at', l.linked_at,
        'last_account_id', l.last_account_id,
        'quiet_start', to_char(l.quiet_start, 'HH24:MI'),
        'quiet_end', to_char(l.quiet_end, 'HH24:MI')
      )
      from public.telegram_links l
    ),
    'connector_grants', private.mcp_grants_export(),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- Reversão (manual, só no local): drop das 8 RPCs, de private.mcp_gate, de
-- private.mcp_grants_export e das duas tabelas; export_my_data volta à versão
-- 10 de 20261220120000_fechamento_e_pix.sql; recriar o "exige aal2" for all nas 6 tabelas como em
-- 20261207150200_lancamentos.sql, 20261209120000_importacao_regras_tags.sql e
-- 20261211120000_painel_reembolsos.sql; tirar o "client_id is null" das outras
-- políticas "exige aal2" (alter policy só com o aal2);
-- cron.unschedule('mcp-delete-previews-retention'); e voltar o require_aal2 da fundação.
-- -----------------------------------------------------------------------------
