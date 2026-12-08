-- =============================================================================
-- Lançamentos: contas, categorias, lançamentos e orçamento.
--
-- Padrão de toda tabela de dados da pessoa (ADR 0012):
--   * user_id com default auth.uid() e cascade a partir de auth.users;
--   * unique (id, user_id), para as FKs compostas: um lançamento só aponta para
--     conta e categoria do MESMO dono, mesmo se uma política tiver bug;
--   * RLS por operação + política restrictive exigindo aal2;
--   * GRANT explícito, com UPDATE só nas colunas editáveis.
-- Dinheiro em centavos (bigint), data de lançamento em data local de
-- America/Belem (ADR 0005).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Contas
-- Os campos de cartão (fechamento, vencimento, limite) chegam na fatia 5.
-- -----------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('checking', 'savings', 'credit_card', 'cash', 'wallet')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create unique index accounts_user_name_key on public.accounts (user_id, lower(name)) where archived_at is null;

-- -----------------------------------------------------------------------------
-- 2. Categorias (com subcategoria de um nível pela FK composta)
-- -----------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  kind text not null check (kind in ('expense', 'income')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (parent_id is distinct from id),
  foreign key (parent_id, user_id) references public.categories (id, user_id)
);

create unique index categories_user_name_kind_key
  on public.categories (user_id, lower(name), kind) where archived_at is null;
create index categories_parent_idx on public.categories (parent_id, user_id);

-- -----------------------------------------------------------------------------
-- 3. Lançamentos
-- Negativo = saída, positivo = entrada. Teto de R$ 1 bilhão por lançamento só
-- para barrar lixo (overflow, valor colado errado).
-- -----------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  category_id uuid,
  amount_cents bigint not null
    check (amount_cents <> 0 and amount_cents between -100000000000 and 100000000000),
  occurred_on date not null check (occurred_on >= date '2000-01-01'),
  description text not null check (char_length(btrim(description)) between 1 and 200),
  source text not null default 'manual' check (source in ('manual', 'import', 'telegram', 'app_chat')),
  status text not null default 'confirmed' check (status in ('pending_review', 'confirmed')),
  -- Hash de importação (ADR 0007): data + valor + descrição + conta. Formato
  -- definido na fatia 4; aqui só garantimos unicidade por dono.
  import_hash text check (import_hash is null or char_length(import_hash) between 16 and 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, import_hash),
  foreign key (account_id, user_id) references public.accounts (id, user_id),
  -- Apagar a categoria só zera category_id; user_id fica (lista de colunas do PG 15+).
  foreign key (category_id, user_id) references public.categories (id, user_id)
    on delete set null (category_id)
);

create index transactions_user_date_idx on public.transactions (user_id, occurred_on desc);
create index transactions_account_idx on public.transactions (account_id, user_id);
create index transactions_category_idx on public.transactions (category_id, user_id);
create index transactions_review_idx on public.transactions (user_id) where status = 'pending_review';

-- -----------------------------------------------------------------------------
-- 4. Orçamento por mês e categoria (ADR 0008)
-- Tabela por mês + categoria com valor planejado: serve ao teto flexível de
-- hoje e ao modo base zero no futuro.
-- -----------------------------------------------------------------------------
create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid not null,
  month date not null check (extract(day from month) = 1),
  planned_cents bigint not null check (planned_cents between 0 and 100000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, category_id, month),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete cascade
);

create index budgets_category_idx on public.budgets (category_id, user_id);

-- -----------------------------------------------------------------------------
-- 5. RLS, triggers e GRANTs (mesmo padrão nas quatro tabelas)
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['accounts', 'categories', 'transactions', 'budgets'] loop
    execute format('alter table public.%I enable row level security', t);

    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_set_updated_at', t
    );

    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      t || ': dono lê', t
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      t || ': dono cria', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t || ': dono altera', t
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      t || ': dono apaga', t
    );
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((select auth.jwt() ->> %L) = %L) with check ((select auth.jwt() ->> %L) = %L)',
      t || ': exige aal2', t, 'aal', 'aal2', 'aal', 'aal2'
    );

    execute format('grant select, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

-- INSERT e UPDATE só nas colunas que a pessoa pode escolher. id, user_id e as
-- datas de controle ficam com o banco.
grant insert (name, kind) on public.accounts to authenticated;
grant update (name, kind, archived_at) on public.accounts to authenticated;

grant insert (parent_id, name, kind) on public.categories to authenticated;
grant update (parent_id, name, kind, archived_at) on public.categories to authenticated;

grant insert (account_id, category_id, amount_cents, occurred_on, description, source, status, import_hash)
  on public.transactions to authenticated;
grant update (account_id, category_id, amount_cents, occurred_on, description, status)
  on public.transactions to authenticated;

grant insert (category_id, month, planned_cents) on public.budgets to authenticated;
grant update (planned_cents) on public.budgets to authenticated;
