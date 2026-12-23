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
for t in invoice_payment_guard record_invoice_payment undo_quote_approval record_agency_payment; do
  echo "# $t"
  OUT=$(run_suite "t_$t" "$ROOT/supabase/tests/bootstrap.sql" "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" \
    "$ROOT/supabase/migrations/20261012_undo_quote_approval.sql" "$ROOT/supabase/migrations/20261014_agency_payment_atomic.sql" \
    "$ROOT/supabase/tests/$t.test.sql")
  echo "$OUT"
  if echo "$OUT" | grep -qE 'FAILED|ERROR'; then FAIL=1; fi
done
echo "# enquiry_assistant (applied twice)"
OUT=$(run_suite t_assistant "$ROOT/supabase/tests/bootstrap.sql" "$ROOT/supabase/migrations/20261223_enquiry_assistant.sql" \
  "$ROOT/supabase/migrations/20261223_enquiry_assistant.sql" "$ROOT/supabase/tests/enquiry_assistant.test.sql")
echo "$OUT"
if ! echo "$OUT" | grep -q 'ok - ' || echo "$OUT" | grep -qE 'FAILED|ERROR'; then FAIL=1; fi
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
echo "# pre-flight stops when a dependency is missing"
"$PGBIN/createdb" $CONN t_pre_base
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_pre_base -f "$ROOT/supabase/tests/bootstrap.sql" >/dev/null
PRE=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_pre_base -f "$ROOT/supabase/checks/20261012_preflight.sql" 2>&1 || true)
if echo "$PRE" | grep -q 'pre-flight part A passed' && ! echo "$PRE" | grep -q 'ERROR'; then echo "ok - pre-flight passes on a complete schema";
else echo "FAILED: pre-flight on a complete schema"; echo "$PRE" | tail -5; FAIL=1; fi
n=0
while IFS='|' read -r what break expect; do
  n=$((n+1)); "$PGBIN/createdb" $CONN -T t_pre_base "t_pre_$n"
  psql -X -q -v ON_ERROR_STOP=1 $CONN -d "t_pre_$n" -c "$break" >/dev/null 2>&1
  PRE=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d "t_pre_$n" -f "$ROOT/supabase/checks/20261012_preflight.sql" 2>&1 || true)
  if echo "$PRE" | grep -q 'PRE-FLIGHT FAILED' && echo "$PRE" | grep -qF "$expect" && ! echo "$PRE" | grep -q 'part A passed'; then
    echo "ok - pre-flight stops: $what"
  else echo "FAILED: pre-flight did not stop for: $what"; echo "$PRE" | tail -3; FAIL=1; fi
done <<'CASES'
no receipt_number column|alter table public.invoice_payments drop column receipt_number|column public.invoice_payments.receipt_number
no receipt-number sequence|drop sequence public.receipt_number_seq|sequence public.receipt_number_seq
admin role can't use the receipt-number sequence|revoke usage on sequence public.receipt_number_seq from authenticated|USAGE on public.receipt_number_seq
no package_quotes table|drop table public.package_quotes cascade|table public.package_quotes
package_quotes missing an approval column|alter table public.package_quotes drop column approved_riyal|column public.package_quotes.approved_riyal
no agency_bills table|drop table public.agency_bills cascade|table public.agency_bills
agency_bills without quote_id|alter table public.agency_bills drop column quote_id|column public.agency_bills.quote_id
allocations not removed with their bill|alter table public.agency_payment_allocations drop constraint agency_payment_allocations_bill_id_fkey|ON DELETE CASCADE
no reset_quote_approval(uuid, boolean)|drop function public.reset_quote_approval(uuid, boolean)|function public.reset_quote_approval(uuid, boolean)
no fmt_rs(numeric)|drop function public.fmt_rs(numeric)|function public.fmt_rs(numeric)
no invoices_before_write trigger|drop trigger invoices_before_write on public.invoices|trigger invoices_before_write
tickets without invoice_id|alter table public.tickets drop column invoice_id|column public.tickets.invoice_id
row-level security off|alter table public.invoice_payments disable row level security|row-level security on public.invoice_payments
an invoice already overpaid|alter table public.invoice_payments disable trigger user; insert into public.invoices (number, customer_name, items) values ('X', 'X', '[{"qty":1,"unit_price":10}]'); insert into public.invoice_payments (invoice_id, amount) select id, 20 from public.invoices|already be paid beyond its total
CASES
echo "# verify script is read-only and finds nothing to report before applying"
NV=$(psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d t_pre_base -c "\\i $ROOT/supabase/checks/20261012_verify.sql" 2>&1 || true)
# Only "still sets receipt numbers" is already true before (the old trigger does that too).
if echo "$NV" | grep -v '^payment trigger still sets receipt numbers|t$' | grep -qE '\|t$|ERROR' || [ "$(echo "$NV" | grep -c '|f$')" -ne 11 ]; then echo "FAILED: verify before applying should be all false"; echo "$NV"; FAIL=1;
else echo "ok - verify script: every migration check false before applying (none is always true)"; fi
echo "# documented apply: one transaction, recorded in the migration history"
"$PGBIN/createdb" $CONN -T t_pre_base t_apply
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_apply -c "create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)" >/dev/null
APPLY="psql -X -q -v ON_ERROR_STOP=1 --single-transaction $CONN -d t_apply -f $ROOT/supabase/migrations/20261012_invoice_payment_guard.sql -f $ROOT/supabase/migrations/20261012_undo_quote_approval.sql -f $ROOT/supabase/rollout/20261012_record_history.sql"
q() { psql -X -q -tA $CONN -d t_apply -c "$1"; }
# A failure at the very end must leave nothing behind.
if $APPLY -c "select 1/0" >/dev/null 2>&1; then echo "FAILED: forced error did not stop the apply"; FAIL=1; fi
if [ "$(q "select (to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)') is null)::text || ',' || (select count(*) from supabase_migrations.schema_migrations) || ',' || (select count(*) from information_schema.columns where table_name = 'invoice_payments' and column_name = 'request_id')")" = "true,0,0" ]; then
  echo "ok - an error during the single-transaction apply leaves no new objects and no history rows"; else echo "FAILED: partial apply left changes"; FAIL=1; fi
if $APPLY >/dev/null 2>&1 && $APPLY >/dev/null 2>&1 && [ "$(q "select string_agg(version || ':' || name, ' ' order by version) from supabase_migrations.schema_migrations")" = "20261012000001:invoice_payment_guard 20261012000002:undo_quote_approval" ]; then
  echo "ok - the documented apply command works (twice) and records each migration once"; else echo "FAILED: documented apply / history"; FAIL=1; fi
if psql -X -q -v ON_ERROR_STOP=1 --single-transaction $CONN -d t_apply -f "$ROOT/supabase/rollback/20261012_rollback.sql" >/dev/null 2>&1 \
  && [ "$(q "select count(*) from supabase_migrations.schema_migrations")" = "0" ]; then
  echo "ok - rollback also removes the history rows"; else echo "FAILED: rollback history cleanup"; FAIL=1; fi
if psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_pre_base -f "$ROOT/supabase/rollout/20261012_record_history.sql" 2>&1 | grep -q 'nothing recorded'; then
  echo "ok - without a history table the history step does nothing and says so"; else echo "FAILED: history step without table"; FAIL=1; fi
echo "# concurrency"
"$PGBIN/createdb" $CONN t_race
for f in bootstrap.sql; do psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_race -f "$ROOT/supabase/tests/$f" >/dev/null; done
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_race -f "$ROOT/supabase/migrations/20261012_invoice_payment_guard.sql" >/dev/null
"$ROOT/supabase/tests/concurrency.test.sh" "$CONN -d t_race" || FAIL=1
echo "# 20261014: pre-flight, apply in one transaction (twice), verify, rollback keeps every record, re-apply"
"$PGBIN/createdb" $CONN -T t_pre_base t_ag
qa() { psql -X -q -tA $CONN -d t_ag -c "$1"; }
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_ag -c "create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)" >/dev/null
AGPRE=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_ag -f "$ROOT/supabase/checks/20261014_preflight.sql" 2>&1 || true)
echo "$AGPRE" | grep -q 'pre-flight part A passed' && ! echo "$AGPRE" | grep -q ERROR && echo "ok - 20261014 pre-flight passes on a complete schema" || { echo "FAILED: 20261014 pre-flight"; echo "$AGPRE" | tail -3; FAIL=1; }
NOTYET=$(psql -X -q -tA $CONN -d t_ag -f "$ROOT/supabase/checks/20261014_verify.sql" 2>&1 || true)
if echo "$NOTYET" | grep -qE '\|t$|ERROR' || [ "$(echo "$NOTYET" | grep -c '|f$')" -ne 9 ]; then echo "FAILED: 20261014 verify before applying should be all false"; echo "$NOTYET"; FAIL=1;
else echo "ok - 20261014 verify: every check false before applying (none always true)"; fi
# Older data, as it exists before the migration: one payment with nothing allocated, one fully allocated.
qa "insert into admin_emails values ('admin@example.com') on conflict do nothing; insert into agencies (id, name) values ('00000000-0000-0000-0000-0000000f0001', 'Old Agency');
    insert into agency_bills (id, agency_id, source, description, amount) values ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-0000000f0001', 'manual', 'Old bill', 100000);
    insert into agency_payments (id, agency, agency_id, amount) values ('00000000-0000-0000-0000-0000000f0003', 'Old Agency', '00000000-0000-0000-0000-0000000f0001', 30000),
                                                                ('00000000-0000-0000-0000-0000000f0004', 'Old Agency', '00000000-0000-0000-0000-0000000f0001', 20000);
    insert into agency_payment_allocations (payment_id, bill_id, amount) values ('00000000-0000-0000-0000-0000000f0004', '00000000-0000-0000-0000-0000000f0002', 20000);" >/dev/null
SNAP="select string_agg(id||':'||voucher_number||':'||amount, ',' order by id) from agency_payments"
ASNAP="select string_agg(payment_id||':'||bill_id||':'||amount, ',' order by payment_id, bill_id) from agency_payment_allocations"
P0=$(qa "$SNAP"); A0=$(qa "$ASNAP")
APPLY="psql -X -q -v ON_ERROR_STOP=1 --single-transaction $CONN -d t_ag -f $ROOT/supabase/migrations/20261014_agency_payment_atomic.sql -f $ROOT/supabase/rollout/20261014_record_history.sql"
if $APPLY >/dev/null 2>&1 && $APPLY >/dev/null 2>&1; then echo "ok - 20261014 applies in one transaction, twice"; else echo "FAILED: 20261014 apply"; FAIL=1; fi
[ "$(qa "$SNAP")" = "$P0" ] && [ "$(qa "$ASNAP")" = "$A0" ] && [ "$(qa "select count(*) from agency_payments where explicit_allocation or request_id is not null")" = "0" ] \
  && echo "ok - applying changed no existing payment or allocation (none marked explicit)" || { echo "FAILED: apply changed existing rows"; FAIL=1; }
AV=$(psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d t_ag -f "$ROOT/supabase/checks/20261014_verify.sql" 2>&1)
if echo "$AV" | grep -qE '\|f$|ERROR'; then echo "FAILED: 20261014 verify"; echo "$AV"; FAIL=1; else echo "ok - 20261014 verify: every check true after applying"; fi
[ "$(qa "select count(*) from supabase_migrations.schema_migrations where version = '20261014000001'")" = "1" ] && echo "ok - recorded once in the migration history" || { echo "FAILED: history"; FAIL=1; }
# A new payment and a later allocation, then roll back: everything saved must still be there.
qa "select set_config('request.jwt.claims', '{\"email\":\"admin@example.com\"}', false);
    select record_agency_payment('00000000-0000-0000-0000-0000000f0001', null, 50000, 'bank', '', '', 'new', '[{\"bill_id\":\"00000000-0000-0000-0000-0000000f0002\",\"amount\":10000}]', '55555555-5555-5555-5555-555555555555');" >/dev/null
P1=$(qa "$SNAP"); A1=$(qa "$ASNAP")
RB14="psql -X -q -v ON_ERROR_STOP=1 $CONN -f $ROOT/supabase/rollback/20261014_rollback.sql" # has its own BEGIN/COMMIT
echo "# 20261014 rollback: refusals, snapshot checks before COMMIT, concurrent payments (each case on its own copy)"
"$ROOT/supabase/tests/agency_rollback.test.sh" "$CONN" "$PGBIN" t_ag || FAIL=1
if $RB14 -d t_ag >/dev/null 2>&1 \
   && [ "$(qa "$SNAP")" = "$P1" ] && [ "$(qa "$ASNAP")" = "$A1" ] \
   && [ "$(qa "select count(*) from pg_proc where proname in ('record_agency_payment','allocate_agency_advance','agency_allocation_lines_check','agency_allocation_lines_norm')")" = "0" ] \
   && [ "$(qa "select count(*) from supabase_migrations.schema_migrations where version = '20261014000001'")" = "0" ] \
   && [ "$(qa "select explicit_allocation from agency_payments where request_id = '55555555-5555-5555-5555-555555555555'")" = "t" ]; then
  echo "ok - rollback removes only the functions and the history row; every payment, voucher number and allocation is kept"
else echo "FAILED: 20261014 rollback"; FAIL=1; fi
TWICE=$($RB14 -d t_ag 2>&1 || true)
echo "$TWICE" | grep -qF "STOP (pre-check): history row 20261014000001 agency_payment_atomic found 0 times" \
  && echo "ok - 20261014 rollback refuses to run a second time" || { echo "FAILED: 20261014 rollback ran twice"; FAIL=1; }
if $APPLY >/dev/null 2>&1 && ! psql -X -q -tA $CONN -d t_ag -f "$ROOT/supabase/checks/20261014_verify.sql" 2>&1 | grep -qE '\|f$|ERROR'; then
  echo "ok - 20261014 applies again after the rollback and verifies"; else echo "FAILED: 20261014 re-apply"; FAIL=1; fi
echo "# 20261014 pre-flight stops when a dependency is missing"
m=0
while IFS='|' read -r what break expect; do
  m=$((m+1)); "$PGBIN/createdb" $CONN -T t_pre_base "t_agpre_$m"
  psql -X -q -v ON_ERROR_STOP=1 $CONN -d "t_agpre_$m" -c "$break" >/dev/null 2>&1
  PRE=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d "t_agpre_$m" -f "$ROOT/supabase/checks/20261014_preflight.sql" 2>&1 || true)
  if echo "$PRE" | grep -q 'PRE-FLIGHT FAILED' && echo "$PRE" | grep -qF "$expect" && ! echo "$PRE" | grep -q 'part A passed'; then
    echo "ok - 20261014 pre-flight stops: $what"
  else echo "FAILED: 20261014 pre-flight did not stop for: $what"; echo "$PRE" | tail -3; FAIL=1; fi
done <<'CASES'
no voucher-number sequence|drop sequence public.voucher_number_seq cascade|sequence public.voucher_number_seq
admin role can't use the voucher sequence|revoke usage on sequence public.voucher_number_seq from authenticated|USAGE on public.voucher_number_seq
no allocation trigger|drop trigger agency_allocations_before_write on public.agency_payment_allocations|trigger agency_allocations_before_write
no voucher trigger|drop trigger agency_payments_before_write on public.agency_payments|trigger agency_payments_before_write
allocations not unique per payment and bill|alter table public.agency_payment_allocations drop constraint agency_payment_allocations_payment_id_bill_id_key|unique (payment_id, bill_id)
agencies missing contact details|alter table public.agencies drop column phone|column public.agencies.phone
row-level security off on agency payments|alter table public.agency_payments disable row level security|row-level security on public.agency_payments
request_id already there with another type|alter table public.agency_payments add column request_id text|wrong type
CASES
echo "# agency payment concurrency"
"$PGBIN/createdb" $CONN t_agrace
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_agrace -f "$ROOT/supabase/tests/bootstrap.sql" >/dev/null
psql -X -q -v ON_ERROR_STOP=1 --single-transaction $CONN -d t_agrace -f "$ROOT/supabase/migrations/20261014_agency_payment_atomic.sql" >/dev/null
"$ROOT/supabase/tests/agency_concurrency.test.sh" "$CONN -d t_agrace" || FAIL=1
echo "# hotel saves: version check and clean-up fence under concurrency (real 20261018 migration)"
"$PGBIN/createdb" $CONN t_fence
psql -X -q -v ON_ERROR_STOP=1 $CONN -d t_fence -f "$ROOT/supabase/tests/bootstrap.sql" -f "$ROOT/supabase/migrations/20261018_site_hotels.sql" \
  -c "grant all on public.site_hotels to anon, authenticated" >/dev/null 2>&1 # as Supabase's default privileges do
"$ROOT/supabase/tests/hotel_fence.test.sh" "$CONN -d t_fence" || FAIL=1
echo "# site_hotels (20261018) on staging: apply with production's history record, verify, grants"
"$ROOT/supabase/tests/site_hotels_staging.test.sh" "$CONN" "$PGBIN" || FAIL=1
echo "# gallery read policy (20261020): storage removals as an admin, pre-flight, verify, rollback"
"$ROOT/supabase/tests/gallery_admin_read.test.sh" "$CONN" "$PGBIN" || FAIL=1
PASSED=$(echo "$OUT" | grep -c 'ok - ' || true)
[ "$FAIL" = "0" ] && echo "# all database tests passed" || { echo "# database tests FAILED"; exit 1; }
