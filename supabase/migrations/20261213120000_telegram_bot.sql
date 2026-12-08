-- =============================================================================
-- Fatia 7a: bot do Telegram (ADR 0018). Vínculo por link direto, lançamento
-- por frase com botões, /saldo, /mes e fila de revisão pelo bot.
--
-- A Edge Function telegram roda com a chave de serviço, sem pessoa logada. Ela
-- descobre a pessoa pelo chat vinculado (telegram_user_for_chat) e chama as
-- funções abaixo com p_user_id. Todas são security definer, só o service_role
-- executa, e o filtro por pessoa fica aqui, num lugar só (o pgTAP confere).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Vínculo por link direto
-- O app pede um token de 128 bits (22 caracteres base64url), válido por 10
-- minutos, e abre t.me/<bot>?start=<token>. Com 128 bits não há o que adivinhar;
-- o hash SHA-256 sem sal basta. O banco guarda só o hash.
-- -----------------------------------------------------------------------------
create or replace function public.create_telegram_link_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_token text;
begin
  if not private.rate_limit_hit('telegram_code:' || v_user_id, 5, interval '1 hour') then
    raise exception 'muitas tentativas, espere um pouco' using errcode = 'PT429';
  end if;

  v_token := rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');

  insert into public.telegram_links (user_id, code_hash, code_expires_at)
  values (v_user_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '10 minutes')
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, code_expires_at = excluded.code_expires_at;

  perform private.log_security_event('telegram_code_created');
  return v_token;
end;
$$;

-- Conta usada quando a frase não cita nenhuma: a última que o bot usou.
alter table public.telegram_links
  add column last_account_id uuid,
  add foreign key (last_account_id, user_id)
    references public.accounts (id, user_id) on delete set null (last_account_id);

-- A pessoa lê a coluna (o export_my_data roda com as permissões dela).
grant select (last_account_id) on public.telegram_links to authenticated;

-- Vincula o chat ao dono do token, de forma atômica e uma vez só: o mesmo
-- update confere o hash e a validade e apaga o código. Devolve 'linked',
-- 'invalid', 'chat_in_use' ou 'rate_limited'. O limite por chat só contém
-- carga: com 128 bits, errar o token não aproxima ninguém do certo.
create function public.telegram_link_chat(p_chat_id bigint, p_token text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if p_chat_id is null then
    return 'invalid';
  end if;
  if not private.rate_limit_hit('telegram_link:' || p_chat_id, 10, interval '1 hour') then
    return 'rate_limited';
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{22}$' then
    return 'invalid';
  end if;
  if exists (select 1 from public.telegram_links where chat_id = p_chat_id) then
    return 'chat_in_use';
  end if;

  update public.telegram_links
  set chat_id = p_chat_id,
      linked_at = now(),
      code_hash = null,
      code_expires_at = null,
      last_account_id = null
  where code_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and code_expires_at > now()
  returning user_id into v_user_id;

  if v_user_id is null then
    return 'invalid';
  end if;

  perform private.log_security_event_for(v_user_id, 'telegram_linked');
  return 'linked';
exception
  -- Outro vínculo pegou o mesmo chat no meio do caminho.
  when unique_violation then
    return 'chat_in_use';
end;
$$;

-- Dono do chat vinculado, ou null. É a allowlist do bot.
create function public.telegram_user_for_chat(p_chat_id bigint)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.user_id
  from public.telegram_links l
  where l.chat_id = p_chat_id and l.linked_at is not null;
$$;

-- /sair no bot. Devolve se havia vínculo.
create function public.telegram_unlink_chat(p_chat_id bigint)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  delete from public.telegram_links where chat_id = p_chat_id returning user_id into v_user_id;
  if v_user_id is null then
    return false;
  end if;
  perform private.log_security_event_for(v_user_id, 'telegram_unlinked');
  return true;
end;
$$;

-- Desvincular pelo app (Ajustes). Antes era um DELETE direto na tabela, que
-- não deixava rastro; agora passa por aqui e fica no histórico de segurança,
-- como o /sair. Só desvincular de fato (com chat) gera o evento: apagar um
-- link ainda não usado não.
create function public.unlink_my_telegram()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_aal2();
  v_chat_id bigint;
begin
  delete from public.telegram_links where user_id = v_user_id returning chat_id into v_chat_id;
  if not found then
    return false;
  end if;
  if v_chat_id is not null then
    perform private.log_security_event('telegram_unlinked');
  end if;
  return true;
end;
$$;

revoke execute on function public.unlink_my_telegram() from public, anon;
grant execute on function public.unlink_my_telegram() to authenticated;

-- O DELETE direto sai: o único caminho do app é a função acima.
drop policy "telegram_links: dono desvincula" on public.telegram_links;
revoke delete on public.telegram_links from authenticated;

-- -----------------------------------------------------------------------------
-- 2. Idempotência do webhook
-- O Telegram reenvia o update quando a resposta falha. O bot reivindica o
-- update_id antes de agir: reenviado, não age de novo (no máximo uma vez).
-- Fica no schema private (fora da API) e some depois de 2 dias.
-- -----------------------------------------------------------------------------
create table private.telegram_updates (
  update_id bigint primary key,
  received_at timestamptz not null default now()
);

create index telegram_updates_received_idx on private.telegram_updates (received_at);

create function public.telegram_claim_update(p_update_id bigint)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into private.telegram_updates (update_id) values (p_update_id)
  on conflict (update_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

select cron.schedule(
  'telegram-updates-retention',
  '27 7 * * *',
  $$delete from private.telegram_updates where received_at < now() - interval '2 days'$$
);

-- -----------------------------------------------------------------------------
-- 3. O que o bot lê
-- -----------------------------------------------------------------------------

-- Contas ativas, categorias, regras de categoria e a última conta do bot.
create function public.bot_context(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'name', a.name,
        'kind', a.kind,
        'openingBalanceCents', a.opening_balance_cents
      ) order by lower(a.name), a.id)
      from public.accounts a
      where a.user_id = p_user_id and a.archived_at is null
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'kind', c.kind,
        'parentId', c.parent_id,
        'archivedAt', c.archived_at
      ) order by lower(c.name), c.id)
      from public.categories c
      where c.user_id = p_user_id
    ), '[]'::jsonb),
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'pattern', r.pattern,
        'categoryId', r.category_id,
        'hits', r.hits,
        'updatedAt', r.updated_at
      ) order by r.pattern)
      from public.category_rules r
      where r.user_id = p_user_id
    ), '[]'::jsonb),
    'lastAccountId', (select l.last_account_id from public.telegram_links l where l.user_id = p_user_id)
  );
$$;

-- Valor de cada lançamento das contas ativas, para o core somar os saldos
-- (regra 7: o total sai do core, não do banco). Igual ao que o app lê.
create function public.bot_balance_rows(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('accountId', t.account_id, 'amountCents', t.amount_cents)),
    '[]'::jsonb
  )
  from public.transactions t
  join public.accounts a on a.id = t.account_id and a.user_id = t.user_id
  where t.user_id = p_user_id and a.archived_at is null;
$$;

-- O próximo lançamento da fila de revisão depois de p_after_id (na ordem de
-- data e id), quantos o bot pode revisar e quantos ficam só para o app. Sem
-- p_after_id (ou se ele sumiu), começa do início.
--
-- Ficam só para o app os casos em que a revisão de lá oferece uma saída que o
-- bot não tem:
--   * pagamento de fatura: importado, positivo, numa conta de cartão, ainda sem
--     transferência (o app registra como transferência, mark_card_payment);
--   * possível duplicado: importado com um lançamento não importado da mesma
--     conta, mesmo valor e até 3 dias de diferença (DUPLICATE_WINDOW_DAYS do
--     core). Aqui basta existir um candidato: é um filtro mais largo que o
--     pareamento do core (findLikelyManualDuplicates), então o bot nunca mostra
--     algo que o app marcaria como duplicado. Quem decide continua sendo o app.
create function public.bot_review_next(p_user_id uuid, p_after_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with after as (
    select t.occurred_on, t.id
    from public.transactions t
    where t.id = p_after_id and t.user_id = p_user_id
  ),
  pending as (
    select
      t.*,
      a.name as account_name,
      (
        t.source = 'import' and (
          (a.kind = 'credit_card' and t.amount_cents > 0 and t.transfer_id is null)
          or exists (
            select 1 from public.transactions m
            where m.user_id = t.user_id
              and m.account_id = t.account_id
              and m.source <> 'import'
              and m.amount_cents = t.amount_cents
              and m.occurred_on between t.occurred_on - 3 and t.occurred_on + 3
          )
        )
      ) as app_only
    from public.transactions t
    join public.accounts a on a.id = t.account_id and a.user_id = t.user_id
    where t.user_id = p_user_id and t.status = 'pending_review'
  ),
  next_item as (
    select p.id, p.description, p.amount_cents, p.occurred_on, p.category_id, p.account_name
    from pending p
    where not p.app_only
      and (
        not exists (select 1 from after)
        or (p.occurred_on, p.id) > (select occurred_on, id from after)
      )
    order by p.occurred_on, p.id
    limit 1
  )
  select jsonb_build_object(
    'remaining', (select count(*) from pending where not app_only),
    'appOnly', (select count(*) from pending where app_only),
    'item', (
      select jsonb_build_object(
        'id', n.id,
        'description', n.description,
        'amountCents', n.amount_cents,
        'occurredOn', n.occurred_on,
        'categoryId', n.category_id,
        'accountName', n.account_name
      )
      from next_item n
    )
  );
$$;

-- Um lançamento da pessoa, para o bot redesenhar o cartão depois de um botão.
-- null se não existe ou é de outra pessoa.
create function public.bot_entry(p_user_id uuid, p_transaction_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'description', t.description,
    'amountCents', t.amount_cents,
    'occurredOn', t.occurred_on,
    'categoryId', t.category_id,
    'accountName', a.name,
    'status', t.status,
    'source', t.source
  )
  from public.transactions t
  join public.accounts a on a.id = t.account_id and a.user_id = t.user_id
  where t.id = p_transaction_id and t.user_id = p_user_id;
$$;

-- -----------------------------------------------------------------------------
-- 4. O que o bot grava
-- -----------------------------------------------------------------------------

-- Lançamento por frase: entra pendente na fila de revisão até a pessoa tocar
-- Confirmar (ADR 0018). Conta precisa ser ativa e da pessoa; categoria de
-- outra pessoa ou arquivada vira "sem categoria". Devolve o id, ou null se a
-- conta não vale.
create function public.bot_create_entry(
  p_user_id uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_amount_cents bigint,
  p_occurred_on date,
  p_description text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_category_id uuid;
  v_id uuid;
begin
  if not exists (
    select 1 from public.accounts
    where id = p_account_id and user_id = p_user_id and archived_at is null
  ) then
    return null;
  end if;

  select c.id into v_category_id
  from public.categories c
  where c.id = p_category_id and c.user_id = p_user_id and c.archived_at is null;

  insert into public.transactions (
    user_id, account_id, category_id, amount_cents, occurred_on, description, source, status
  )
  values (
    p_user_id, p_account_id, v_category_id, p_amount_cents, p_occurred_on, p_description,
    'telegram', 'pending_review'
  )
  returning id into v_id;

  update public.telegram_links set last_account_id = p_account_id where user_id = p_user_id;
  return v_id;
end;
$$;

-- Confirma um lançamento pendente (do bot ou da importação), com a categoria
-- escolhida (ou a que ele já tem), e aprende a regra como o confirm_review.
-- Devolve 'confirmed', 'already' (já estava confirmado), 'missing' (não existe
-- ou é de outra pessoa) ou 'invalid_category'.
create function public.bot_confirm_entry(
  p_user_id uuid,
  p_transaction_id uuid,
  p_category_id uuid default null,
  p_pattern text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_category_id uuid;
  v_count integer;
begin
  if p_category_id is not null and not exists (
    select 1 from public.categories
    where id = p_category_id and user_id = p_user_id and archived_at is null
  ) then
    return 'invalid_category';
  end if;

  -- Os botões só oferecem categorias do tipo do lançamento; um callback
  -- forjado com receita num gasto (ou o contrário) também é recusado.
  if p_category_id is not null and exists (
    select 1
    from public.transactions t
    join public.categories c on c.id = p_category_id and c.user_id = t.user_id
    where t.id = p_transaction_id and t.user_id = p_user_id
      and c.kind <> case when t.amount_cents < 0 then 'expense' else 'income' end
  ) then
    return 'invalid_category';
  end if;

  update public.transactions t
  set status = 'confirmed', category_id = coalesce(p_category_id, t.category_id)
  where t.id = p_transaction_id and t.user_id = p_user_id and t.status = 'pending_review'
  returning t.category_id into v_category_id;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    if exists (select 1 from public.transactions where id = p_transaction_id and user_id = p_user_id) then
      return 'already';
    end if;
    return 'missing';
  end if;

  -- Mesma regra do learn_category_rules, com o dono explícito (aqui não há
  -- auth.uid()). Padrão fora do formato é ignorado, não derruba a confirmação.
  if v_category_id is not null
     and p_pattern is not null
     and char_length(p_pattern) between 2 and 60
     and p_pattern = btrim(p_pattern)
     and p_pattern = lower(p_pattern) then
    insert into public.category_rules (user_id, pattern, category_id)
    values (p_user_id, p_pattern, v_category_id)
    on conflict (user_id, pattern) do update
      set category_id = excluded.category_id,
          hits = case
            when public.category_rules.category_id = excluded.category_id
              then least(public.category_rules.hits + 1, 1000000)
            else 1
          end;
  end if;

  return 'confirmed';
end;
$$;

-- Desfazer: só apaga o que veio do bot e ainda está pendente. Um callback
-- forjado não apaga lançamento do extrato nem um já confirmado.
-- Devolve 'deleted' ou 'missing'.
create function public.bot_undo_entry(p_user_id uuid, p_transaction_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.transactions
  where id = p_transaction_id
    and user_id = p_user_id
    and source = 'telegram'
    and status = 'pending_review';
  get diagnostics v_count = row_count;
  return case when v_count = 1 then 'deleted' else 'missing' end;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Só o servidor executa
-- -----------------------------------------------------------------------------
revoke execute on function public.telegram_link_chat(bigint, text) from public, anon, authenticated;
revoke execute on function public.telegram_user_for_chat(bigint) from public, anon, authenticated;
revoke execute on function public.telegram_unlink_chat(bigint) from public, anon, authenticated;
revoke execute on function public.telegram_claim_update(bigint) from public, anon, authenticated;
revoke execute on function public.bot_context(uuid) from public, anon, authenticated;
revoke execute on function public.bot_balance_rows(uuid) from public, anon, authenticated;
revoke execute on function public.bot_review_next(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.bot_entry(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.bot_create_entry(uuid, uuid, uuid, bigint, date, text) from public, anon, authenticated;
revoke execute on function public.bot_confirm_entry(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.bot_undo_entry(uuid, uuid) from public, anon, authenticated;

grant execute on function public.telegram_link_chat(bigint, text) to service_role;
grant execute on function public.telegram_user_for_chat(bigint) to service_role;
grant execute on function public.telegram_unlink_chat(bigint) to service_role;
grant execute on function public.telegram_claim_update(bigint) to service_role;
grant execute on function public.bot_context(uuid) to service_role;
grant execute on function public.bot_balance_rows(uuid) to service_role;
grant execute on function public.bot_review_next(uuid, uuid) to service_role;
grant execute on function public.bot_entry(uuid, uuid) to service_role;
grant execute on function public.bot_create_entry(uuid, uuid, uuid, bigint, date, text) to service_role;
grant execute on function public.bot_confirm_entry(uuid, uuid, uuid, text) to service_role;
grant execute on function public.bot_undo_entry(uuid, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Exportação dos dados (LGPD): format_version 6, com a última conta do bot.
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
    'format_version', 6,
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
      select jsonb_build_object('chat_id', l.chat_id, 'linked_at', l.linked_at, 'last_account_id', l.last_account_id)
      from public.telegram_links l
    ),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.security_events e), '[]')
  ) into v_result;

  perform private.log_security_event('data_exported');
  return v_result;
end;
$$;
