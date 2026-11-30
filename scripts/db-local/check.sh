#!/usr/bin/env bash
# Database checks without Docker (see README.md): fresh DB → stand-in → migrations → seed → checks.
#   scripts/db-local/check.sh                 pgTAP, every file
#   scripts/db-local/check.sh 33_cms_core.sql pgTAP, chosen files
#   scripts/db-local/check.sh --lint          plpgsql_check, as CI's `supabase db lint`
#   scripts/db-local/check.sh --advisors      Supabase advisors
#   scripts/db-local/check.sh --types         regenerate src/types/database.ts
# Needs (Debian/Ubuntu): postgresql-16 postgresql-16-pgtap postgresql-16-plpgsql-check, run as root.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
PGD=${DB_LOCAL_DIR:-/var/lib/postgresql/db-local}
PORT=${DB_LOCAL_PORT:-55432}
BIN=/usr/lib/postgresql/16/bin
export PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres PGPASSWORD=postgres
URL="postgresql://postgres:postgres@127.0.0.1:$PORT/t?sslmode=disable"
CLI="$REPO/node_modules/@supabase/cli-linux-x64/bin/supabase"

if ! pg_isready -q 2>/dev/null; then
  mkdir -p "$PGD" && chown -R postgres "$PGD"
  [ -d "$PGD/data" ] || su postgres -c "$BIN/initdb -D $PGD/data -U postgres -A trust" >/dev/null
  su postgres -c "$BIN/pg_ctl -D $PGD/data -o '-p $PORT -c listen_addresses=127.0.0.1 -k $PGD' -l $PGD/pg.log -w start" >/dev/null
fi
psql -q -d postgres -c 'drop database if exists t' -c 'create database t' \
  -c 'alter database t set search_path to "$user", public, extensions' >/dev/null
export PGDATABASE=t
psql -q -v ON_ERROR_STOP=1 -f "$HERE/supabase-stand-in.sql" >/dev/null 2>&1
for f in "$REPO"/supabase/migrations/*.sql; do
  psql -q -1 -v ON_ERROR_STOP=1 -f "$f" >/dev/null || { echo "Migration failed: $f"; exit 1; }
done
psql -q -1 -v ON_ERROR_STOP=1 -f "$REPO/supabase/seed.sql" >/dev/null || { echo "Seed failed"; exit 1; }

case "${1:-}" in
  --lint) exec "$CLI" db lint --remote="$URL" --level warning ;;
  --advisors) exec "$CLI" db advisors --remote="$URL" ;;
  --types)
    "$CLI" gen types typescript --remote="$URL" 2>/dev/null |
      npx prettier --stdin-filepath src/types/database.ts > "$REPO/src/types/database.ts"
    echo "src/types/database.ts regenerated" ;;
  *)
    cd "$REPO/supabase/tests"
    files=("$@"); [ ${#files[@]} -eq 0 ] && files=(*.sql)
    pg_prove --ext .sql 000_setup_helpers.sql $(printf '%s\n' "${files[@]}" | grep -v '^000_') ;;
esac
