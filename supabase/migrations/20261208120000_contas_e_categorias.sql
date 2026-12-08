-- =============================================================================
-- Fatia 3: saldo inicial da conta e regras da árvore de categorias.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Saldo inicial
-- O saldo de uma conta é o saldo inicial + os lançamentos dela, somados no core.
-- Coluna, e não um lançamento "Saldo inicial": um lançamento entraria como
-- receita e distorceria o painel, os orçamentos e os relatórios. Pode ser
-- negativo (conta que já começa no vermelho). Mesmo teto dos lançamentos.
-- -----------------------------------------------------------------------------
alter table public.accounts
  add column opening_balance_cents bigint not null default 0
    check (opening_balance_cents between -100000000000 and 100000000000);

grant insert (opening_balance_cents) on public.accounts to authenticated;
grant update (opening_balance_cents) on public.accounts to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Árvore de categorias: um nível só, sem misturar gasto com receita
-- A FK composta já garante que a mãe é da mesma pessoa. Este trigger garante:
--   * a mãe é de primeiro nível (não existe neta);
--   * quem tem filhas não vira filha;
--   * mãe e filha têm o mesmo tipo (e quem tem filhas não muda de tipo).
-- Os códigos em `message` são lidos pelo app para mostrar o texto certo.
-- security invoker: lê só o que a própria pessoa enxerga pela RLS.
-- -----------------------------------------------------------------------------
create function private.check_category_tree()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent_parent uuid;
  v_parent_kind text;
begin
  if new.parent_id is not null then
    select c.parent_id, c.kind into v_parent_parent, v_parent_kind
    from public.categories c
    where c.id = new.parent_id and c.user_id = new.user_id;

    -- Mãe inexistente: a FK composta responde com o erro dela.
    if found then
      if v_parent_parent is not null then
        raise exception 'category_depth' using errcode = 'check_violation',
          detail = 'A categoria-mãe já é uma subcategoria.';
      end if;
      if v_parent_kind <> new.kind then
        raise exception 'category_kind' using errcode = 'check_violation',
          detail = 'Mãe e subcategoria precisam ser do mesmo tipo.';
      end if;
    end if;

    if tg_op = 'UPDATE' and exists (
      select 1 from public.categories c where c.parent_id = new.id and c.user_id = new.user_id
    ) then
      raise exception 'category_depth' using errcode = 'check_violation',
        detail = 'Uma categoria com subcategorias não pode virar subcategoria.';
    end if;
  end if;

  if tg_op = 'UPDATE' and new.kind <> old.kind and exists (
    select 1 from public.categories c where c.parent_id = new.id and c.user_id = new.user_id
  ) then
    raise exception 'category_kind' using errcode = 'check_violation',
      detail = 'Uma categoria com subcategorias não muda de tipo.';
  end if;

  return new;
end;
$$;

create trigger categories_check_tree
  before insert or update of parent_id, kind on public.categories
  for each row execute function private.check_category_tree();
-- Sem grant de EXECUTE: o Postgres não confere esse privilégio ao disparar
-- trigger (como no set_updated_at). Assim ninguém chama a função direto.
