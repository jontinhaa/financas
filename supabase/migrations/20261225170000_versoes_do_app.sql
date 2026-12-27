-- =============================================================================
-- Versões do app Android (ADR 0041). O app pergunta se há versão mais nova, mostra
-- o que mudou e baixa o arquivo. Quem publica é o fluxo do GitHub, pela função
-- app-release; ninguém mais escreve aqui.
--
-- A lista não é de uma pessoa: fica em private e só sai pela função abaixo, para
-- quem entrou com o 2FA. Não mexe em nenhuma tabela que já existe.
-- =============================================================================

create table private.app_releases (
  channel text not null check (channel in ('teste', 'oficial')),
  version_code integer not null check (version_code between 1 and 2100000000),
  version text not null check (char_length(version) between 1 and 30),
  -- O que mudou, em português, uma frase por linha.
  notes text[] not null check (cardinality(notes) between 1 and 12),
  size_bytes bigint not null check (size_bytes between 1 and 104857600),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  -- Só quando a versão anterior deixa de funcionar com o servidor.
  required boolean not null default false,
  published_at timestamptz not null default now(),
  primary key (channel, version_code)
);

alter table private.app_releases enable row level security;

-- As mais novas que a instalada, da maior para a menor: quem pulou versões vê tudo o que mudou.
create function public.newer_app_releases(p_channel text, p_after integer)
returns table (
  version_code integer,
  version text,
  notes text[],
  size_bytes bigint,
  sha256 text,
  required boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_aal2();
  if auth.jwt() ->> 'client_id' is not null then
    raise exception 'só o app consulta versões' using errcode = '42501';
  end if;
  return query
    select r.version_code, r.version, r.notes, r.size_bytes, r.sha256, r.required
    from private.app_releases r
    where r.channel = p_channel and r.version_code > p_after
    order by r.version_code desc
    limit 10;
end;
$$;

revoke all on function public.newer_app_releases(text, integer) from public, anon;
grant execute on function public.newer_app_releases(text, integer) to authenticated;

-- Publicar de novo a mesma versão troca a linha: repetir o envio não quebra. Devolve
-- os números que já podem sair do armazenamento (ficam as 3 mais novas).
create function public.publish_app_release(
  p_channel text,
  p_version_code integer,
  p_version text,
  p_notes text[],
  p_size_bytes bigint,
  p_sha256 text,
  p_required boolean
)
returns integer[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old integer[];
begin
  insert into private.app_releases
    (channel, version_code, version, notes, size_bytes, sha256, required)
  values (p_channel, p_version_code, p_version, p_notes, p_size_bytes, p_sha256, p_required)
  on conflict (channel, version_code) do update
    set version = excluded.version, notes = excluded.notes, size_bytes = excluded.size_bytes,
        sha256 = excluded.sha256, required = excluded.required, published_at = now();

  select coalesce(array_agg(o.version_code), '{}') into v_old
  from (
    select r.version_code from private.app_releases r
    where r.channel = p_channel
    order by r.version_code desc
    offset 3
  ) o;
  return v_old;
end;
$$;

revoke all on function
  public.publish_app_release(text, integer, text, text[], bigint, text, boolean)
  from public, anon, authenticated;
grant execute on function
  public.publish_app_release(text, integer, text, text[], bigint, text, boolean)
  to service_role;

-- O arquivo fica num espaço privado: só abre com link curto, pedido por quem entrou com o 2FA.
-- O banco dos testes sobe sem o serviço de arquivos, e aí não há o que criar.
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'sem serviço de arquivos: espaço app-releases não criado';
    return;
  end if;
  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('app-releases', 'app-releases', false, 52428800,
            array['application/vnd.android.package-archive'])
    on conflict (id) do nothing
  $sql$;
  execute $sql$
    create policy "app-releases: quem entrou com 2FA baixa"
      on storage.objects for select to authenticated
      using (
        bucket_id = 'app-releases'
        and (select auth.jwt() ->> 'aal') = 'aal2'
        and (select auth.jwt() ->> 'client_id') is null
      )
  $sql$;
end;
$$;
