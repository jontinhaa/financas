-- =============================================================================
-- Fatia 7b: avisos dos vigias pelo Telegram (ADR 0009, 0017 e 0018).
--
-- A mesma rodada da função monitors (pg_cron, a cada 15 minutos) grava os
-- avisos e, depois, entrega pelo Telegram os que têm canal 'telegram':
--   * fora do horário de silêncio da pessoa (padrão 22h às 7h, em Belém);
--   * agrupados numa mensagem só quando são vários;
--   * cada aviso uma vez só: o servidor reivindica (telegram_sent_at) antes de
--     mandar e devolve para a fila se o envio falhar.
-- Aviso que nasce no silêncio espera a primeira rodada depois dele.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Horário de silêncio
-- -----------------------------------------------------------------------------
alter table public.telegram_links
  add column quiet_start time not null default time '22:00',
  add column quiet_end time not null default time '07:00',
  -- O Postgres aceita '24:00' em time, mas o relógio do core vai de 00:00 a
  -- 23:59: o banco recusa, para nenhum horário gravado pela API travar a entrega.
  add constraint telegram_links_quiet_hours_check
    check (quiet_start < time '24:00' and quiet_end < time '24:00');

grant select (quiet_start, quiet_end) on public.telegram_links to authenticated;
grant update (quiet_start, quiet_end) on public.telegram_links to authenticated;

-- A pessoa só ajusta o silêncio do próprio vínculo (o aal2 vem da política
-- restritiva que já vale para a tabela inteira).
create policy "telegram_links: dono ajusta o silêncio"
  on public.telegram_links for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 2. Entrega dos avisos
-- telegram_sent_at: quando o servidor reivindicou o aviso para o Telegram. A
-- pessoa lê (o grant de select é da tabela inteira), mas não grava: o grant de
-- update continua só em read_at e dismissed_at.
-- -----------------------------------------------------------------------------
alter table public.alerts add column telegram_sent_at timestamptz;

create index alerts_telegram_pending_idx on public.alerts (user_id, created_at)
  where telegram_sent_at is null and read_at is null and dismissed_at is null;

-- O que conta como "falta mandar" fica num lugar só: os avisos ainda não
-- mandados, nem lidos, nem dispensados, de vigia ligado com canal telegram,
-- criados depois do vínculo e há no máximo 2 dias (aviso velho fica só no app).
create function private.telegram_pending_alerts(p_user_id uuid)
returns setof public.alerts
language sql
stable
set search_path = ''
as $$
  select a.*
  from public.alerts a
  join public.alert_rules r on r.id = a.rule_id and r.user_id = a.user_id
  join public.telegram_links l on l.user_id = a.user_id
  where a.user_id = p_user_id
    and a.telegram_sent_at is null
    and a.read_at is null
    and a.dismissed_at is null
    and r.enabled
    and r.channel = 'telegram'
    and l.chat_id is not null
    and a.created_at >= l.linked_at
    and a.created_at > now() - interval '2 days';
$$;

revoke execute on function private.telegram_pending_alerts(uuid) from public, anon, authenticated;

-- Quem tem aviso para receber agora: chat vinculado, com o horário de silêncio.
-- O silêncio é conferido no core (isQuietTime), com o relógio de Belém.
create function public.telegram_delivery_targets()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', l.user_id,
    'chatId', l.chat_id,
    'quietStart', to_char(l.quiet_start, 'HH24:MI'),
    'quietEnd', to_char(l.quiet_end, 'HH24:MI')
  ) order by l.user_id), '[]'::jsonb)
  from public.telegram_links l
  where l.chat_id is not null
    and exists (select 1 from private.telegram_pending_alerts(l.user_id));
$$;

-- Reivindica até 30 avisos pendentes da pessoa (os mais antigos) e devolve o
-- que o catálogo precisa para escrever: o payload e só os nomes citados nele
-- (categorias, contas e a descrição dos lançamentos). O Telegram é da própria
-- pessoa, e a política de privacidade diz que os avisos passam por lá.
-- Dois servidores ao mesmo tempo não pegam o mesmo aviso: o update reconfere
-- telegram_sent_at is null, e o segundo espera o lock e não pega nada.
create function public.claim_telegram_alerts(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alerts jsonb;
begin
  with picked as (
    select p.id
    from private.telegram_pending_alerts(p_user_id) p
    order by p.created_at, p.id
    limit 30
  ),
  claimed as (
    update public.alerts a
    set telegram_sent_at = now()
    from picked
    where a.id = picked.id and a.user_id = p_user_id and a.telegram_sent_at is null
    returning a.id, a.monitor_key, a.payload, a.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'monitorKey', c.monitor_key,
    'payload', c.payload
  ) order by c.created_at, c.id), '[]'::jsonb)
  into v_alerts
  from claimed c;

  return jsonb_build_object(
    'alerts', v_alerts,
    -- Só os nomes que os avisos reivindicados citam, em qualquer nível do
    -- payload (categoryId solto ou dentro de listas, como items e up/down).
    'categories', coalesce((
      select jsonb_object_agg(c.id, c.name)
      from public.categories c
      where c.user_id = p_user_id
        and c.id::text in (
          select jsonb_path_query(x.value -> 'payload', 'lax $.**.categoryId') #>> '{}'
          from jsonb_array_elements(v_alerts) x
        )
    ), '{}'::jsonb),
    'accounts', coalesce((
      select jsonb_object_agg(a.id, a.name)
      from public.accounts a
      where a.user_id = p_user_id
        and a.id::text in (
          select jsonb_path_query(x.value -> 'payload', 'lax $.**.accountId') #>> '{}'
          from jsonb_array_elements(v_alerts) x
        )
    ), '{}'::jsonb),
    'transactions', coalesce((
      select jsonb_object_agg(t.id, t.description)
      from public.transactions t
      where t.user_id = p_user_id
        and t.id::text in (
          select jsonb_path_query(x.value -> 'payload', '$.transactions[*].id') #>> '{}'
          from jsonb_array_elements(v_alerts) x
          union
          select jsonb_path_query(x.value -> 'payload', '$.transactionId') #>> '{}'
          from jsonb_array_elements(v_alerts) x
        )
    ), '{}'::jsonb)
  );
end;
$$;

-- O envio falhou: os avisos voltam para a fila da próxima rodada.
create function public.release_telegram_alerts(p_user_id uuid, p_ids uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.alerts
  set telegram_sent_at = null
  where user_id = p_user_id and id = any (p_ids) and telegram_sent_at is not null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.telegram_delivery_targets() from public, anon, authenticated;
revoke execute on function public.claim_telegram_alerts(uuid) from public, anon, authenticated;
revoke execute on function public.release_telegram_alerts(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.telegram_delivery_targets() to service_role;
grant execute on function public.claim_telegram_alerts(uuid) to service_role;
grant execute on function public.release_telegram_alerts(uuid, uuid[]) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Exportação (versão 7): o horário de silêncio entra no telegram_link. O
-- telegram_sent_at já vai junto com cada aviso.
-- -----------------------------------------------------------------------------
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
    'format_version', 7,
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
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;
