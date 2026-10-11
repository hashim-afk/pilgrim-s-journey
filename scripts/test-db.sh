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
for t in invoice_payment_guard record_invoice_payment undo_quote_approval; do
  echo "# $t"
  OUT=$(run_suite "t_$t" "$ROOT/supabase/tests/bootstrap.sql" "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" \
    "$ROOT/supabase/migrations/20261012_undo_quote_approval.sql" "$ROOT/supabase/tests/$t.test.sql")
  echo "$OUT"
  if echo "$OUT" | grep -qE 'FAILED|ERROR'; then FAIL=1; fi
done
echo "# migrations can be run twice"
"$PGBIN/createdb" $CONN t_twice
RERUN=$( { psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_twice -f "$ROOT/supabase/tests/bootstrap.sql" \
  && for i in 1 2; do psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_twice -f "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" \
       && psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_twice -f "$ROOT/supabase/migrations/20261012_undo_quote_approval.sql" || exit 1; done \
  && psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_twice -f "$ROOT/supabase/tests/invoice_payment_guard.test.sql"; } 2>&1)
if echo "$RERUN" | grep -qE 'FAILED|ERROR'; then echo "FAILED: running the migrations twice"; echo "$RERUN" | grep -E 'FAILED|ERROR'; FAIL=1;
else echo "ok - both migrations applied twice in a row without errors, and the payment tests still pass"; fi
echo "# preflight, verify and rollback scripts"
VERIFY=$(psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d t_twice -c "\\i $ROOT/supabase/checks/20261012_verify.sql" 2>&1)
if echo "$VERIFY" | grep -qE '\|f$|ERROR'; then echo "FAILED: verify script"; echo "$VERIFY"; FAIL=1; else echo "ok - verify script: every check true after applying"; fi
"$PGBIN/createdb" $CONN t_rb
RB=$( { psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_rb -f "$ROOT/supabase/tests/bootstrap.sql" \
  && psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_rb -f "$ROOT/supabase/checks/20261012_preflight.sql" \
  && psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_rb -f "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" \
  && psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_rb -f "$ROOT/supabase/migrations/20261012_undo_quote_approval.sql" \
  && psql -X -q -v ON_ERROR_STOP=1 -1 $CONN -d t_rb -f "$ROOT/supabase/rollback/20261012_rollback.sql" \
  && psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d t_rb -c "select (select count(*) from pg_proc where proname in ('record_invoice_payment','undo_quote_approval','invoices_guard_payments')) || ',' || (pg_get_functiondef('public.invoice_payments_before_write'::regproc) like '%cannot exceed%')" \
  && psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_rb -f "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" \
  && psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_rb -f "$ROOT/supabase/migrations/20261012_undo_quote_approval.sql"; } 2>&1)
if echo "$RB" | grep -qE 'ERROR' || ! echo "$RB" | grep -q '^0,false$'; then echo "FAILED: preflight/rollback"; echo "$RB" | tail -5; FAIL=1;
else echo "ok - preflight runs; rollback removes the new functions and restores the old trigger; migrations apply again afterwards"; fi
echo "# concurrency"
"$PGBIN/createdb" $CONN t_race
for f in bootstrap.sql; do psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_race -f "$ROOT/supabase/tests/$f" >/dev/null; done
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_race -f "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" >/dev/null
"$ROOT/supabase/tests/concurrency.test.sh" "$CONN -d t_race" || FAIL=1
PASSED=$(echo "$OUT" | grep -c 'ok - ' || true)
[ "$FAIL" = "0" ] && echo "# all database tests passed" || { echo "# database tests FAILED"; exit 1; }
