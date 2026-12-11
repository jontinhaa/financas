#!/usr/bin/env bash
# Carrega um dump de dados (dump.sh) no Supabase LOCAL e confere, tabela por
# tabela, se o banco ficou com o mesmo número de linhas que o arquivo tem.
#
# Uso: scripts/backup/load-local.sh <arquivo.sql>
#
# APAGA os dados do banco local nas tabelas que o dump traz. Só fala com o
# container local (docker exec), nunca com a produção. O schema precisa estar
# em dia com o do dump: rode antes `pnpm supabase start` na mesma versão do
# repositório que gerou o backup.
set -euo pipefail

dump="${1:?uso: load-local.sh <arquivo.sql>}"
container="${SUPABASE_DB_CONTAINER:-supabase_db_financas}"

# VERBOSITY=sqlstate: o erro sai só com a linha do arquivo e o código
# (ex.: "psql:<stdin>:123: ERROR:  42703"), sem a mensagem, que pode repetir um
# valor da linha de dado. O log do Actions dura mais que os 30 dias da política
# e não pode guardar dado pessoal. O código se procura na tabela de SQLSTATE do
# Postgres; para ver a mensagem inteira, rode a carga no seu computador.
psql_local() {
  local err
  err="$(mktemp)"
  if ! docker exec -i "$container" psql -U postgres -d postgres -X -q \
    -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate "$@" 2>"$err"; then
    echo "Falha no psql: $(grep -m 1 -E 'ERROR|FATAL' "$err" | cut -c1-120)" >&2
    rm -f "$err"
    return 1
  fi
  rm -f "$err"
}

# Linhas de cada tabela no arquivo: o que fica entre "COPY <tabela>" e "\.".
# No formato do COPY, cada linha é um registro (quebras de linha vêm escapadas).
expected="$(
  awk '
    !inside && /^COPY / { table = $2; rows = 0; inside = 1; next }
    inside && $0 == "\\." { print table "\t" rows; inside = 0; next }
    inside { rows++ }
  ' "$dump" | LC_ALL=C sort
)"

if [ -z "$expected" ]; then
  echo "Nenhuma tabela no dump: arquivo vazio ou corrompido." >&2
  exit 1
fi

tables="$(printf '%s\n' "$expected" | cut -f1)"
truncate_list="$(printf '%s\n' "$tables" | paste -sd, -)"

# Tudo numa transação: limpa as tabelas do dump e carrega. Em modo replica,
# os gatilhos e as FKs não disparam (o dump traz FKs circulares em categories).
{
  echo 'begin;'
  echo 'set session_replication_role = replica;'
  echo "truncate $truncate_list cascade;"
  cat "$dump"
  echo 'commit;'
} | psql_local -o /dev/null

count_sql="$(
  printf '%s\n' "$tables" | awk '
    { gsub(/\x27/, "\x27\x27", $0) }
    { printf "%sselect \x27%s\x27, count(*) from %s\n", (NR > 1 ? "union all " : ""), $0, $0 }
  '
)"
actual="$(printf '%s;\n' "$count_sql" | psql_local -A -t -F "$(printf '\t')" | LC_ALL=C sort)"

if ! diff <(printf '%s\n' "$expected") <(printf '%s\n' "$actual"); then
  echo "A contagem do banco restaurado não bate com a do arquivo (diferenças acima)." >&2
  exit 1
fi

echo "Restauração conferida: $(printf '%s\n' "$tables" | wc -l | tr -d ' ') tabelas com a mesma contagem do arquivo."
