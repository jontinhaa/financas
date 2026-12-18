-- =============================================================================
-- Muse público (ADR 0031, revisão de 17/12/2026). O Muse, da Meta, passou a se
-- registrar pelo DCR como cliente público (sem segredo, token_endpoint_auth_method
-- none). A mcp_grant só aceitava cliente confidencial e recusava o Muse com
-- "app desconhecido". Agora aceita também cliente público, mas só quando o
-- redirect cadastrado é exatamente o do Muse. Qualquer outro cliente continua
-- precisando ser confidencial. O resto da função não muda.
-- =============================================================================

create or replace function public.mcp_grant(p_client_id uuid)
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
    where c.id = p_client_id and c.deleted_at is null
      and (
        c.client_type = 'confidential'
        -- O Muse se registra sem segredo; vale só com o redirect exato dele.
        or (c.client_type = 'public'
            and c.redirect_uris = 'https://agent.meta.ai/api/hatch/oauth/callback')
      )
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
