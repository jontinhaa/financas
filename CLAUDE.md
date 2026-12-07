# Finanças — app pessoal de organização financeira

App de finanças pessoais que roda no PC e no celular (PWA), com lançamento de gastos por bot do Telegram e IA aberta.
Uso pessoal do Jhonatan + repositório público de portfólio (com dados fictícios).

Antes de qualquer tarefa, leia `docs/produto.md` (o que o app faz) e `docs/adr/` (por que cada decisão foi tomada).
Não reabra uma decisão registrada em ADR sem avisar e explicar o motivo.

## Stack

- Backend: Supabase (Postgres + Auth + RLS + Edge Functions em Deno). Plano Free.
- Frontend: Vite + React + TypeScript + vite-plugin-pwa, Tailwind + shadcn/ui, Recharts. Deploy na Vercel.
- Bot: Telegram, com grammY, rodando numa Edge Function via webhook.
- IA: Groq (modelo aberto, API compatível com OpenAI) como principal; Amazon Nova Micro (Bedrock) como reserva.
- Monorepo com pnpm workspaces.

## Estrutura

```
apps/web/              PWA
packages/core/         regras de negócio puras (sem banco, sem UI): parsers OFX/CSV,
                       parser de frase, fatura e parcelas, orçamento, previsão
supabase/migrations/   schema + RLS versionados
supabase/functions/    bot (Telegram) e ia (adaptadores de provedor)
supabase/seed.sql      dados FICTÍCIOS para demo e testes
docs/                  produto.md + adr/
.github/workflows/     CI, backup, ping semanal
```

## Regras inegociáveis

1. **Dinheiro é inteiro em centavos** (`bigint` no banco, `number` inteiro no TS). Nunca `float`/`numeric` com casas decimais para cálculo. Formatação para R$ só na camada de UI.
2. **Fuso fixo `America/Belem`** para datas de lançamento, fechamento e vencimento de fatura.
3. **RLS em TODA tabela**, política `user_id = auth.uid()`. Toda migration que cria tabela também cria a política. Existe teste no CI que tenta ler como anônimo e como outro usuário.
4. **Nenhum segredo no código ou no git.** Só `.env.example` é versionado. Segredos de Edge Function vão via `supabase secrets set`.
5. **IA recebe o mínimo:** para lançar, só a frase digitada; para perguntas, só totais agregados calculados no servidor. Nunca extrato bruto, nome de banco, nome de pessoa ou ID de conta. Há teste que inspeciona o payload.
6. **Parser local primeiro:** frases como "almoço 32 inter" são resolvidas por regras no `core`. A IA só entra quando o parser não entende.
7. **Toda regra de cálculo vive em `packages/core`** e tem teste unitário (Vitest). Edge Functions e UI só chamam o core.
8. **Importação idempotente:** cada lançamento importado guarda hash (data + valor + descrição + conta); reimportar não duplica.
9. **Dados reais nunca entram no repositório.** `seed.sql` e fixtures de teste são inventados.

## Convenções

- Código, nomes de tabelas e variáveis em inglês. Interface e mensagens do bot em português brasileiro.
- Commits no padrão Conventional Commits (`feat:`, `fix:`, `test:`, `chore:`, `docs:`).
- Toda decisão nova de arquitetura vira um ADR em `docs/adr/NNNN-titulo.md`.
- Validação de entrada com Zod (formulários, arquivos importados, payload do webhook).

## Como trabalhar

- Uma sessão por fatia (lista abaixo). Começar propondo o plano da fatia, esperar aprovação, depois implementar.
- Ao terminar uma fatia: testes passando, lint e typecheck limpos, commit feito, e atualizar o status abaixo.
- Desenvolvimento local com `supabase start` (Docker). Nunca rodar migration direto na produção sem passar pelo local.

## Fatias (status)

- [ ] 1. Fundação: monorepo pnpm, Supabase CLI local, CI (lint, typecheck, testes, gitleaks)
- [ ] 2. Dados e login: schema, Auth com 2FA (TOTP), RLS + teste de RLS no CI
- [ ] 3. PWA básico: instalável, contas, categorias, lançamento manual
- [ ] 4. Importação OFX/CSV (Itaú, Inter), deduplicação, fila de revisão, regras que aprendem
- [ ] 5. Cartão de crédito: fechamento, vencimento, parcelas nas faturas futuras, limite
- [ ] 6. Painel do mês: linha de ritmo, orçamento flexível, previsão, comparativo, reembolsos, receitas por origem
- [ ] 7. Bot do Telegram: vínculo por código, lançamento por frase, alertas, /saldo e /mes
- [ ] 8. IA: reserva do parser, perguntas no app e no bot, adaptadores Groq/Nova, teste de payload mínimo
- [ ] 9. Produção: instância pessoal, backup criptografado semanal, ping anti-pausa, README de portfólio

## Comandos (preencher na fatia 1)

```
pnpm install
pnpm dev          # PWA local
pnpm test         # Vitest
pnpm lint
supabase start    # banco local
```
