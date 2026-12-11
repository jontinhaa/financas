#!/usr/bin/env bash
# Dump só dos DADOS do banco (o schema vem das migrations do repositório).
# Schemas: auth (contas, 2FA), public (dados do app) e private (configuração).
# Fica de fora o Vault: os segredos dele são cifrados com uma chave do projeto
# e não abrem em outro banco. Depois de restaurar, crie de novo (ADR 0020).
# Ficam de fora também sessões, tokens e o log de auditoria do Auth (IP e
# navegador): restaurar não reativa sessão antiga, e o backup não guarda o
# que não precisa (coleta mínima). Depois de restaurar, todo mundo entra de novo.
#
# Uso: SUPABASE_DB_URL=<url do session pooler> scripts/backup/dump.sh <saida.sql>
# O arquivo sai em TEXTO PURO, com dados reais: criptografe e apague em seguida.
set -euo pipefail

out="${1:?uso: dump.sh <saida.sql>}"
: "${SUPABASE_DB_URL:?defina SUPABASE_DB_URL (string do session pooler do projeto)}"

pnpm exec supabase db dump --db-url "$SUPABASE_DB_URL" \
  --data-only --use-copy --schema auth,public,private \
  --exclude auth.sessions,auth.refresh_tokens,auth.one_time_tokens,auth.flow_state,auth.audit_log_entries,auth.mfa_amr_claims,auth.mfa_challenges \
  -f "$out"

if ! grep -q '^COPY "public"."profiles"' "$out"; then
  echo "O dump não tem public.profiles: algo saiu errado, backup cancelado." >&2
  exit 1
fi
