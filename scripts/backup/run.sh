#!/usr/bin/env bash
# Backup completo, como o workflow roda (ADR 0020):
#   1. dump dos dados da produção;
#   2. carga no Supabase local e conferência da contagem de cada tabela;
#   3. criptografia com age, para as chaves públicas em AGE_RECIPIENT.
# O texto puro só existe numa pasta temporária, apagada ao sair.
#
# Uso: SUPABASE_DB_URL=... AGE_RECIPIENT='age1... [age1...]' scripts/backup/run.sh <pasta de saída>
# Precisa do Supabase local de pé (pnpm supabase start) e do age instalado.
set -euo pipefail

outdir="${1:?uso: run.sh <pasta de saída>}"
: "${AGE_RECIPIENT:?defina AGE_RECIPIENT (uma ou mais chaves públicas age1..., separadas por espaço)}"

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

recipients=()
for key in $AGE_RECIPIENT; do
  case "$key" in
    age1*) recipients+=(-r "$key") ;;
    *)
      echo "AGE_RECIPIENT só aceita chaves públicas (age1...). Nunca a chave privada." >&2
      exit 1
      ;;
  esac
done

plain="$work/data.sql"
"$here/dump.sh" "$plain"
"$here/load-local.sh" "$plain"

mkdir -p "$outdir"
name="backup-$(date -u +%Y-%m-%d).sql.age"
age "${recipients[@]}" -o "$outdir/$name" "$plain"
echo "Backup criptografado: $name ($(wc -c < "$outdir/$name" | tr -d ' ') bytes)"
