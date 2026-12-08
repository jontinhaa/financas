-- =============================================================================
-- seed.sql — dados FICTÍCIOS para desenvolvimento local, demo e testes.
--
-- Regra 9 do AGENTS.md: dados reais NUNCA entram aqui. Nomes, valores,
-- descrições e contas são inventados. Nada de CPF, agência, conta ou extrato.
--
-- Roda só no `supabase db reset` local. Nunca em produção.
-- =============================================================================

-- Local: cadastro aberto, para testar o fluxo de cadastro e os testes de
-- integração. A instância pessoal fica em 'allowlist' (padrão da migration).
update private.app_settings set signup_mode = 'open';

-- -----------------------------------------------------------------------------
-- Usuários de demonstração (senha só do ambiente local: Demo-Financas-2026)
-- No primeiro login, o app pede para ativar o 2FA, como para qualquer pessoa.
-- -----------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('Demo-Financas-2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'ana@exemplo.test'),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'bruno@exemplo.test')
) as u (id, email);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(), u.id, u.id::text, 'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  now(), now(), now()
from auth.users u
where u.email in ('ana@exemplo.test', 'bruno@exemplo.test');

-- O trigger on_auth_user_created já criou perfil, categorias e vigias.
update public.profiles set display_name = 'Ana' where user_id = 'a0000000-0000-4000-8000-000000000001';
update public.profiles set display_name = 'Bruno' where user_id = 'b0000000-0000-4000-8000-000000000002';

insert into public.consents (user_id, kind, policy_version, granted)
values
  ('a0000000-0000-4000-8000-000000000001', 'privacy_policy', '2026-12-07', true),
  ('b0000000-0000-4000-8000-000000000002', 'privacy_policy', '2026-12-07', true);

-- -----------------------------------------------------------------------------
-- Contas e lançamentos inventados
-- -----------------------------------------------------------------------------
insert into public.accounts (id, user_id, name, kind, card_closing_day, card_due_day, card_limit_cents)
values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Banco Laranja', 'checking', null, null, null),
  ('a1000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Cartão Roxo', 'credit_card', 3, 10, 500000),
  ('a1000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'Carteira', 'cash', null, null, null),
  ('b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'Banco Azul', 'checking', null, null, null);

insert into public.transactions (user_id, account_id, category_id, amount_cents, occurred_on, description, source, status)
select
  'a0000000-0000-4000-8000-000000000001', t.account_id::uuid,
  (select id from public.categories
    where user_id = 'a0000000-0000-4000-8000-000000000001' and name = t.category),
  t.amount_cents, t.occurred_on::date, t.description, t.source, t.status
from (values
  ('a1000000-0000-4000-8000-000000000001', 'Salário',      520000, '2026-12-01', 'Salário empresa fictícia', 'manual',   'confirmed'),
  ('a1000000-0000-4000-8000-000000000001', 'Moradia',     -150000, '2026-12-02', 'Aluguel',                  'manual',   'confirmed'),
  ('a1000000-0000-4000-8000-000000000002', 'Mercado',      -28790, '2026-12-03', 'Supermercado Bom Preço',   'import',   'confirmed'),
  ('a1000000-0000-4000-8000-000000000003', 'Alimentação',   -3200, '2026-12-04', 'Almoço',                   'telegram', 'confirmed'),
  ('a1000000-0000-4000-8000-000000000002', 'Assinaturas',   -3990, '2026-12-05', 'Streaming de filmes',      'import',   'pending_review'),
  ('a1000000-0000-4000-8000-000000000002', null,            -12500, '2026-12-06', 'Loja de ferragens',        'import',   'pending_review')
) as t (account_id, category, amount_cents, occurred_on, description, source, status);

-- Cartão Roxo (fecha dia 3, vence dia 10): uma compra em 3 parcelas, já com
-- as datas que o core escolheria (ADR 0015), e o pagamento da fatura de
-- novembro (fatura anterior ao app) como transferência do Banco Laranja.
insert into public.transactions (
  user_id, account_id, category_id, amount_cents, occurred_on, description,
  installment_group_id, installment_number, installment_count
)
select
  'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002',
  (select id from public.categories
    where user_id = 'a0000000-0000-4000-8000-000000000001' and name = 'Compras'),
  p.amount_cents, p.occurred_on::date, 'Geladeira da loja fictícia',
  'a2000000-0000-4000-8000-000000000001', p.n, 3
from (values
  (1, -60001, '2026-11-20'),
  (2, -60000, '2026-12-20'),
  (3, -60000, '2027-01-20')
) as p (n, amount_cents, occurred_on);

insert into public.transactions (user_id, account_id, amount_cents, occurred_on, description, transfer_id)
values
  ('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', -35000,
    '2026-11-10', 'Pagamento da fatura Cartão Roxo', 'a3000000-0000-4000-8000-000000000001'),
  ('a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', 35000,
    '2026-11-10', 'Pagamento da fatura Cartão Roxo', 'a3000000-0000-4000-8000-000000000001');

insert into public.transactions (user_id, account_id, category_id, amount_cents, occurred_on, description)
select
  'b0000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001',
  (select id from public.categories where user_id = 'b0000000-0000-4000-8000-000000000002' and name = 'Transporte'),
  -4500, date '2026-12-05', 'Corrida de aplicativo';

insert into public.budgets (user_id, category_id, month, planned_cents)
select 'a0000000-0000-4000-8000-000000000001', id, date '2026-12-01', 80000
from public.categories
where user_id = 'a0000000-0000-4000-8000-000000000001' and name = 'Mercado';

-- Fatia 6a (ADR 0016): um mês inteiro antes de dezembro, para a média, a
-- linha de ritmo e a previsão terem com o que comparar, e um reembolso em
-- aberto ("Bia me deve metade do almoço"). Tudo inventado.
insert into public.transactions (user_id, account_id, category_id, amount_cents, occurred_on, description)
select
  'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001',
  (select id from public.categories
    where user_id = 'a0000000-0000-4000-8000-000000000001' and name = t.category),
  t.amount_cents, t.occurred_on::date, t.description
from (values
  ('Salário',      520000, '2026-11-01', 'Salário empresa fictícia'),
  ('Moradia',     -150000, '2026-11-02', 'Aluguel'),
  ('Mercado',      -61240, '2026-11-14', 'Supermercado Bom Preço'),
  ('Transporte',   -18000, '2026-11-18', 'Combustível'),
  ('Lazer',         -9500, '2026-11-22', 'Cinema')
) as t (category, amount_cents, occurred_on, description);

insert into public.reimbursements (user_id, expense_transaction_id, debtor_name, amount_cents)
select 'a0000000-0000-4000-8000-000000000001', id, 'Bia', 1600
from public.transactions
where user_id = 'a0000000-0000-4000-8000-000000000001' and description = 'Almoço';

-- -----------------------------------------------------------------------------
-- Fatia 6b (ADR 0009 e 0017): vigias.
-- -----------------------------------------------------------------------------
-- A agenda local: o pg_cron chama a função monitors pelo gateway (kong) a cada
-- 15 minutos. O segredo abaixo é só do ambiente local, igual ao do
-- supabase/config.jsonc (edge_runtime.secrets). Em produção, os dois vêm de
-- `vault.create_secret` e `supabase secrets set` (docs/instancia-propria.md).
select vault.create_secret('http://kong:8000/functions/v1/monitors', 'monitors_url', 'Função dos vigias (local)');
select vault.create_secret('local-only-monitors-secret', 'monitors_secret', 'Segredo dos vigias, só do ambiente local');

-- A assinatura cobrada duas vezes no cartão, para a Coruja ter o que ver.
insert into public.transactions (user_id, account_id, category_id, amount_cents, occurred_on, description, source, status)
select
  'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002',
  (select id from public.categories
    where user_id = 'a0000000-0000-4000-8000-000000000001' and name = 'Assinaturas'),
  -3990, date '2026-12-06', 'Streaming de filmes', 'import', 'pending_review';

-- Dois avisos prontos, para a caixa de avisos não abrir vazia na demo: a
-- cobrança repetida acima e o fechamento de novembro (sem histórico antes
-- dele, então sem média). Os mesmos que a função geraria.
with streaming as (
  select array_agg(id order by occurred_on) as ids,
         array_agg(occurred_on order by occurred_on) as days
  from public.transactions
  where user_id = 'a0000000-0000-4000-8000-000000000001' and description = 'Streaming de filmes'
)
insert into public.alerts (user_id, rule_id, monitor_key, persona, dedupe_key, payload, created_at)
select
  r.user_id, r.id, r.monitor_key, r.persona,
  'dup:' || least(s.ids[1], s.ids[2]) || ':' || greatest(s.ids[1], s.ids[2]),
  jsonb_build_object(
    'type', 'duplicate_charge',
    'accountId', 'a1000000-0000-4000-8000-000000000002',
    'amountCents', 3990,
    'transactions', jsonb_build_array(
      jsonb_build_object('id', s.ids[1], 'occurredOn', s.days[1]),
      jsonb_build_object('id', s.ids[2], 'occurredOn', s.days[2])
    )
  ),
  timestamptz '2026-12-06 10:15-03'
from public.alert_rules r, streaming s
where r.user_id = 'a0000000-0000-4000-8000-000000000001' and r.monitor_key = 'duplicate_charge';

insert into public.alerts (user_id, rule_id, monitor_key, persona, dedupe_key, payload, created_at, read_at)
select
  r.user_id, r.id, r.monitor_key, r.persona, 'close:2026-11',
  jsonb_build_object(
    'type', 'monthly_close',
    'month', '2026-11',
    'spentCents', 298741,
    'incomeCents', 520000,
    'averageSpentCents', null,
    'up', '[]'::jsonb,
    'down', '[]'::jsonb,
    'overBudget', '[]'::jsonb,
    'nextMonthEstimateCents', 298741
  ),
  timestamptz '2026-12-01 09:00-03',
  timestamptz '2026-12-01 12:30-03'
from public.alert_rules r
where r.user_id = 'a0000000-0000-4000-8000-000000000001' and r.monitor_key = 'monthly_close';
