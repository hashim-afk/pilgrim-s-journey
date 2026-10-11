#!/usr/bin/env bash
# Database tests for the SQL migrations. Starts a THROWAWAY local Postgres in a temp folder,
# loads supabase/tests/bootstrap.sql (a minimal copy of the live schema), applies the migrations under test,
# runs the tests, then deletes everything. It never connects to Supabase.
# Needs the Postgres server binaries (initdb, pg_ctl, postgres) on PATH or in /usr/lib/postgresql/*/bin.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="$(dirname "$(command -v initdb 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/initdb | tail -1)")"
TMP="$(mktemp -d)"
PORT="${PGTEST_PORT:-54329}"
cleanup() { "$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
RUNAS=""
if [ "$(id -u)" = "0" ]; then id pgtest >/dev/null 2>&1 || useradd -M pgtest; chown -R pgtest "$TMP"; RUNAS="runuser -u pgtest --"; fi
$RUNAS "$PGBIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -w start >/dev/null
CONN="-h $TMP -p $PORT -U postgres"
run_suite() { # $1 = db name, $2... = sql files
  local db=$1; shift
  createdb_cmd="$PGBIN/createdb $CONN $db"; $createdb_cmd
  for f in "$@"; do psql -X -q -v ON_ERROR_STOP=1 $CONN -d "$db" -f "$f" 2>&1 | grep -E 'ok - |FAILED|ERROR' || true; done
}
FAIL=0
for t in invoice_payment_guard undo_quote_approval; do
  echo "# $t"
  OUT=$(run_suite "t_$t" "$ROOT/supabase/tests/bootstrap.sql" "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" \
    "$ROOT/supabase/migrations/20261012_undo_quote_approval.sql" "$ROOT/supabase/tests/$t.test.sql")
  echo "$OUT"
  if echo "$OUT" | grep -qE 'FAILED|ERROR'; then FAIL=1; fi
done
echo "# concurrency"
"$PGBIN/createdb" $CONN t_race
for f in bootstrap.sql; do psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_race -f "$ROOT/supabase/tests/$f" >/dev/null; done
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_race -f "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" >/dev/null
"$ROOT/supabase/tests/concurrency.test.sh" "$CONN -d t_race" || FAIL=1
PASSED=$(echo "$OUT" | grep -c 'ok - ' || true)
[ "$FAIL" = "0" ] && echo "# all database tests passed" || { echo "# database tests FAILED"; exit 1; }
