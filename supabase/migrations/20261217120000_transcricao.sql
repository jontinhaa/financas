-- =============================================================================
-- Fatia 13a: áudio no Telegram (aditivo ao ADR 0019).
--
-- A transcrição tem consentimento próprio ('voice_transcription'): o áudio vai
-- inteiro ao provedor, sem a máscara que o texto tem, então o "sim" da IA de
-- texto não cobre a voz (LGPD, finalidade específica). Só o app liga (aal2,
-- pelas políticas que consents já tem); o bot só pergunta.
--
-- A cota conta segundos cobrados, não chamadas: o provedor cobra no mínimo
-- 10 s por pedido. Teto de 300 s por dia de Belém (cerca de 30 áudios curtos).
-- Nada do áudio fica no banco: nem o arquivo, nem o id, nem a transcrição.
-- =============================================================================

alter table public.consents drop constraint consents_kind_check;
alter table public.consents
  add constraint consents_kind_check
  check (kind in ('privacy_policy', 'ai_processing', 'voice_transcription'));

-- O consentimento vigente de um tipo: a linha mais recente. Sem linha, desligado.
create function private.consent_granted(p_user_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select c.granted
       from public.consents c
      where c.user_id = p_user_id and c.kind = p_kind
      order by c.created_at desc
      limit 1),
    false
  );
$$;

-- Mesma assinatura e mesmo resultado de antes; agora é um caso da genérica.
create or replace function private.ai_consent_granted(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.consent_granted(p_user_id, 'ai_processing');
$$;

-- Soma `p_cost` na cota do dia de Belém (regra 2) se ainda couber em `p_max`
-- e diz se coube. Pedido recusado não soma: um áudio de 30 s barrado não
-- impede um de 10 s que ainda cabe. Com `p_charge` falso, só confere. A cota
-- volta à meia-noite local. Extraída do ai_gate para a IA e a transcrição
-- contarem o dia do mesmo jeito.
create function private.daily_quota_hit(
  p_key text,
  p_cost integer,
  p_max integer,
  p_charge boolean default true
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_day_start timestamptz;
  v_used integer;
begin
  v_day_start := date_trunc('day', now() at time zone 'America/Belem') at time zone 'America/Belem';

  delete from private.rate_limits where key = p_key and window_start < v_day_start;

  if not p_charge then
    select r.hits into v_used
      from private.rate_limits r
     where r.key = p_key and r.window_start = v_day_start;
    return coalesce(v_used, 0) + p_cost <= p_max;
  end if;

  if p_cost > p_max then
    return false;
  end if;

  insert into private.rate_limits as r (key, window_start, hits)
  values (p_key, v_day_start, p_cost)
  on conflict (key, window_start) do update set hits = r.hits + p_cost
    where r.hits + p_cost <= p_max
  returning hits into v_used;

  return v_used is not null;
end;
$$;

create or replace function private.ai_gate(p_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or not private.ai_consent_granted(p_user_id) then
    return 'off';
  end if;
  if not private.daily_quota_hit('ai:' || p_user_id, 1, 40) then
    return 'rate_limited';
  end if;
  return 'ok';
end;
$$;

revoke execute on function private.consent_granted(uuid, text) from public, anon, authenticated;
revoke execute on function private.daily_quota_hit(text, integer, integer, boolean) from public, anon, authenticated;

-- Bot: pode transcrever este áudio agora? 'ok', 'off' (sem consentimento) ou
-- 'rate_limited' (não cabe nos segundos do dia). Áudio fora de 1 a 30 s é
-- recusado antes, no bot; aqui é a segunda trava. Quem está desligado não
-- gasta cota. O bot pergunta duas vezes: antes de baixar, só conferindo
-- (`p_charge` falso), e depois de baixar, cobrando os segundos medidos pelo
-- tamanho do arquivo. Assim download que falha não gasta cota.
create function public.bot_transcription_allowed(
  p_user_id uuid,
  p_seconds integer,
  p_charge boolean default true
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_seconds is null or p_seconds < 1 or p_seconds > 30 then
    raise exception 'duração fora do limite' using errcode = '22023';
  end if;
  if p_user_id is null or not private.consent_granted(p_user_id, 'voice_transcription') then
    return 'off';
  end if;
  if not private.daily_quota_hit(
    'stt:' || p_user_id, greatest(10, p_seconds), 300, coalesce(p_charge, true)
  ) then
    return 'rate_limited';
  end if;
  return 'ok';
end;
$$;

revoke execute on function public.bot_transcription_allowed(uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.bot_transcription_allowed(uuid, integer, boolean) to service_role;
