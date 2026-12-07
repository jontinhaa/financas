# 0001 — Supabase como backend

Status: aceito (2026-12-05)

## Contexto
O app precisa funcionar no PC e no celular com os mesmos dados, receber mensagens do Telegram e chamar IA. Isso exige um servidor sempre ligado. Dev solo, custo alvo zero.

## Decisão
Supabase plano Free: Postgres (500 MB por projeto), Auth, RLS e Edge Functions num serviço só.
Alternativas descartadas: Cloudflare Workers + D1 (não tem login pronto; limite diário corta consultas) e Neon (só banco, falta o resto).

## Consequências
- O plano Free pausa o projeto após 7 dias sem atividade. Mitigação: job semanal no GitHub Actions que faz uma consulta leve.
- O plano Free não tem backup diário. Mitigação: dump semanal criptografado (ADR 0006).
- Postgres puro + migrations versionadas = dá pra sair do Supabase levando o banco.
