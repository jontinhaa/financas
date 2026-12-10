-- =============================================================================
-- Fatia 8: IA como reserva do parser e tradutora de perguntas (ADR 0019).
--
-- A IA é opcional e começa desligada. Cada pessoa liga a sua em Ajustes; o
-- consentimento fica em public.consents, como o da política (registro só de
-- inclusão: ligar e desligar são linhas novas, vale a mais recente).
--
-- O banco não sabe nada de provedor: só responde se a pessoa pode usar a IA
-- agora (consentimento + limite diário). Nenhum dado financeiro sai daqui.
-- =============================================================================

alter table public.consents drop constraint consents_kind_check;
alter table public.consents
  add constraint consents_kind_check check (kind in ('privacy_policy', 'ai_processing'));

-- Quantas chamadas à IA por pessoa por dia. Protege a cota grátis do
-- provedor e o bolso de quem paga a instância. O parser local não conta.
-- 40 cobre um dia de uso pesado: quase tudo o parser resolve sozinho.

-- O consentimento vigente para a IA: a linha mais recente. Sem linha, desligada.
create function private.ai_consent_granted(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select c.granted
       from public.consents c
      where c.user_id = p_user_id and c.kind = 'ai_processing'
      order by c.created_at desc
      limit 1),
    false
  );
$$;

-- Confere e conta uma chamada. Devolve 'ok', 'off' (sem consentimento) ou
-- 'rate_limited' (passou do limite do dia). Quem está desligado não gasta cota.
-- O dia é o de Belém (regra 2): a cota volta à meia-noite local, e não às 21h,
-- como faria a janela de private.rate_limit_hit, alinhada ao UTC.
create function private.ai_gate(p_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_day_start timestamptz;
  v_hits integer;
begin
  if p_user_id is null or not private.ai_consent_granted(p_user_id) then
    return 'off';
  end if;

  v_key := 'ai:' || p_user_id;
  v_day_start := date_trunc('day', now() at time zone 'America/Belem') at time zone 'America/Belem';

  insert into private.rate_limits as r (key, window_start, hits)
  values (v_key, v_day_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;

  delete from private.rate_limits where key = v_key and window_start < v_day_start;

  if v_hits > 40 then
    return 'rate_limited';
  end if;
  return 'ok';
end;
$$;

revoke execute on function private.ai_consent_granted(uuid) from public, anon, authenticated;
revoke execute on function private.ai_gate(uuid) from public, anon, authenticated;

-- App: a função assistant chama com o JWT da pessoa (aal2).
create function public.ai_allowed()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return private.ai_gate(private.require_aal2());
end;
$$;

revoke execute on function public.ai_allowed() from public, anon;
grant execute on function public.ai_allowed() to authenticated;

-- Bot: a função telegram roda com a chave de serviço e passa a pessoa do chat
-- vinculado, como as outras funções do bot (ADR 0018).
create function public.bot_ai_allowed(p_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return private.ai_gate(p_user_id);
end;
$$;

revoke execute on function public.bot_ai_allowed(uuid) from public, anon, authenticated;
grant execute on function public.bot_ai_allowed(uuid) to service_role;
