#!/usr/bin/env bash
# Tests for supabase/rollback/20261014_rollback.sql: refusals, the snapshot checks before COMMIT, and concurrent payments.
# Usage: agency_rollback.test.sh "<psql connection args>" <pg bin dir> <template db>
#   <template db> must have migration 20261014 applied and recorded, with some payments. A throwaway local database only:
#   every case runs on its own copy, and some cases need a superuser (event triggers stand in for unexpected changes).
set -uo pipefail
CONN="$1"; PGBIN="$2"; TPL="$3"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RB="${RB_FILE:-$ROOT/supabase/rollback/20261014_rollback.sql}" # RB_FILE: only to compare other versions
FAIL=0
ok() { echo "ok - $1"; }
bad() { echo "FAILED: $1"; FAIL=1; }
N=0
fresh() { N=$((N+1)); DB="t_rb_$N"; "$PGBIN/createdb" $CONN -T "$TPL" "$DB"; }
q() { psql -X -q -tA $CONN -d "$DB" -c "$1"; }
run_rb() { psql -X -q -v ON_ERROR_STOP=1 $CONN -d "$DB" -f "$RB" 2>&1; }
# Everything a refused rollback must leave exactly as it was. (The voucher sequence is reported separately: nextval()
# is never rolled back in Postgres, so a case that advances it on purpose moves it by itself.)
STATE="select (select count(*) from pg_proc where proname in ('record_agency_payment','allocate_agency_advance','agency_allocation_lines_check','agency_allocation_lines_norm'))
  || '/' || (select count(*) from supabase_migrations.schema_migrations where version = '20261014000001')
  || '/' || md5((select string_agg(to_jsonb(p)::text, ',' order by id) from agency_payments p))
  || '/' || md5((select string_agg(to_jsonb(a)::text, ',' order by id) from agency_payment_allocations a))
  || '/' || md5(concat_ws('|', (select prosrc from pg_proc where proname = 'fmt_rs'),
       (select string_agg(pg_get_expr(polqual, polrelid), ',') from pg_policy where polname = 't_pol'),
       (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
         where d.adrelid = 'public.agency_bills'::regclass and a.attname = 'description'),
       has_table_privilege('anon', 'public.agencies', 'select')::text,
       (select tgenabled::text from pg_trigger where tgname = 'invoices_before_write'),
       (select count(*) from pg_class where relname in ('t_extra', 't_idx2'))::text))"
# A test policy that the policy case below changes.
SETUP="create policy t_pol on public.agencies for select to authenticated using (true)"

# ------------------------------------------------------------------ refusals before anything changes, and changes
# made during the rollback (by an event trigger that fires on each DROP FUNCTION) that must be caught before COMMIT.
while IFS='|' read -r what break expect; do
  fresh; q "$SETUP" >/dev/null
  BEFORE=$(q "$STATE")
  q "$break" >/dev/null 2>&1
  OUT=$(run_rb || true)
  q "drop event trigger if exists t_sabotage" >/dev/null 2>&1
  # undo the refusal cases' own setup (they changed the database before the rollback ran)
  case "$what" in
    "history row missing") q "update supabase_migrations.schema_migrations set version = '20261014000001' where version = 'x20261014000001'" >/dev/null ;;
    "a function missing") q "alter function public.x_norm(jsonb) rename to agency_allocation_lines_norm" >/dev/null ;;
    "an extra overload") q "drop function public.record_agency_payment(int)" >/dev/null ;;
  esac
  [ "$what" = "history table missing" ] && q "alter table public.schema_migrations set schema supabase_migrations" >/dev/null
  if echo "$OUT" | grep -qF "$expect" && [ "$(q "$STATE")" = "$BEFORE" ]; then ok "rollback refuses and changes nothing: $what"
  else bad "rollback did not refuse cleanly: $what"; echo "$OUT" | grep -E 'ERROR' | head -2; fi
done <<'CASES'
history row missing|update supabase_migrations.schema_migrations set version = 'x20261014000001' where version = '20261014000001'|STOP (pre-check): history row 20261014000001 agency_payment_atomic found 0 times
history table missing|alter table supabase_migrations.schema_migrations set schema public|STOP (pre-check): supabase_migrations.schema_migrations does not exist
a function missing|alter function public.agency_allocation_lines_norm(jsonb) rename to x_norm|STOP (pre-check): one of the four 20261014 functions is missing
an extra overload|create function public.record_agency_payment(int) returns int language sql as 'select 1'|STOP (pre-check): expected 4 matching functions in schema public, found 5
a payment changes during the rollback|create function public.t_s() returns event_trigger language plpgsql as $$ begin update public.agency_payments set reference = concat(reference, 'x') where id = (select id from public.agency_payments order by id limit 1); end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): agency payments changed
the voucher sequence moves during the rollback|create function public.t_s() returns event_trigger language plpgsql as $$ begin perform nextval('public.voucher_number_seq'); end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|voucher number sequence changed
a new table appears|create function public.t_s() returns event_trigger language plpgsql as $$ begin create table if not exists public.t_extra (); end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): another object in schema public changed
a new index appears|create function public.t_s() returns event_trigger language plpgsql as $$ begin create index if not exists t_idx2 on public.agency_bills (amount); end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): another object in schema public changed
another function's body changes (same signature)|create function public.t_s() returns event_trigger language plpgsql as $$ begin execute 'create or replace function public.fmt_rs(x numeric) returns text language sql immutable set search_path = public as ''select ''''changed''''::text'''; end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): another object in schema public changed
a column default changes|create function public.t_s() returns event_trigger language plpgsql as $$ begin alter table public.agency_bills alter column description set default 'changed'; end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): another object in schema public changed
a policy expression changes (same name)|create function public.t_s() returns event_trigger language plpgsql as $$ begin alter policy t_pol on public.agencies using (false); end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): another object in schema public changed
a table grant changes|create function public.t_s() returns event_trigger language plpgsql as $$ begin revoke select on public.agencies from anon; end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): another object in schema public changed
a trigger is disabled|create function public.t_s() returns event_trigger language plpgsql as $$ begin alter table public.invoices disable trigger invoices_before_write; end $$; create event trigger t_sabotage on sql_drop execute function public.t_s()|STOP (validation): another object in schema public changed
CASES

# ------------------------------------------------------------------ the normal rollback, then a second attempt
fresh
BEFORE=$(q "select md5((select string_agg(to_jsonb(p)::text, ',' order by id) from agency_payments p)) || md5((select string_agg(to_jsonb(a)::text, ',' order by id) from agency_payment_allocations a)) || (select last_value from voucher_number_seq)")
OUT=$(run_rb || true)
AFTER=$(q "select md5((select string_agg(to_jsonb(p)::text, ',' order by id) from agency_payments p)) || md5((select string_agg(to_jsonb(a)::text, ',' order by id) from agency_payment_allocations a)) || (select last_value from voucher_number_seq)")
if ! echo "$OUT" | grep -q ERROR && [ "$BEFORE" = "$AFTER" ] \
   && [ "$(q "select count(*) from pg_proc where proname in ('record_agency_payment','allocate_agency_advance','agency_allocation_lines_check','agency_allocation_lines_norm')")" = "0" ]; then
  ok "rollback succeeds on the expected state; every payment and allocation row and the voucher sequence are unchanged"
else bad "normal rollback"; echo "$OUT" | grep ERROR | head -2; fi
OUT=$(run_rb || true)
echo "$OUT" | grep -qF "STOP (pre-check): history row 20261014000001 agency_payment_atomic found 0 times" \
  && ok "rollback refuses to run a second time" || bad "rollback ran a second time"

# ------------------------------------------------------------------ concurrency
ADMIN="select set_config('request.jwt.claims', '{\"email\":\"admin@example.com\"}', false);"
AGENCY=$(psql -X -q -tA $CONN -d "$TPL" -c "select agency_id from agency_payments where agency_id is not null order by id limit 1")
BILL=$(psql -X -q -tA $CONN -d "$TPL" -c "select b.id from agency_bills b where b.agency_id = '$AGENCY' and b.amount > coalesce((select sum(amount) from agency_payment_allocations a where a.bill_id = b.id), 0) + 1000 order by b.id limit 1")

# 1. A payment is being saved (its transaction is still open) when the rollback starts: the rollback waits at most 5 s,
#    then stops; nothing has changed, and the payment can still finish.
fresh; BEFORE=$(q "$STATE")
psql -X -q $CONN -d "$DB" -c "begin; $ADMIN select record_agency_payment('$AGENCY', null, 1000, 'bank', '', '', 'in flight', '[]', gen_random_uuid()); select pg_sleep(8); rollback;" >/dev/null 2>&1 &
BG=$!; sleep 1
T0=$(date +%s); OUT=$(run_rb || true); T1=$(date +%s); wait $BG
if echo "$OUT" | grep -q "lock timeout" && [ $((T1 - T0)) -ge 4 ] && [ $((T1 - T0)) -le 8 ] && [ "$(q "$STATE")" = "$BEFORE" ]; then
  ok "a payment still being saved: the rollback waited $((T1 - T0)) s, stopped on its 5 s lock timeout, and changed nothing"
else bad "rollback vs in-flight payment ($((T1 - T0)) s)"; echo "$OUT" | grep ERROR | head -2; fi

# 2. A payment arrives while the rollback is running (slowed down here by 4 x 0.5 s in an event trigger): the payment
#    waits for the rollback's lock, the rollback is not disturbed and succeeds, and the payment is then saved whole
#    (or, if it fails, saves nothing) - never a payment without its allocation.
fresh
q "create function public.t_slow() returns event_trigger language plpgsql as \$\$ begin perform pg_sleep(0.5); end \$\$; create event trigger t_slow on sql_drop execute function public.t_slow()" >/dev/null
P0=$(q "select count(*) from agency_payments")
( run_rb > "/tmp/rb_conc_$$.out" 2>&1 ) & RBG=$!
sleep 0.7
T0=$(date +%s.%N)
PAY=$(psql -X -q -tA $CONN -d "$DB" -c "$ADMIN select record_agency_payment('$AGENCY', null, 1000, 'bank', '', '', 'during rollback', '[{\"bill_id\":\"$BILL\",\"amount\":1000}]', '77777777-7777-7777-7777-777777777777');" 2>&1)
T1=$(date +%s.%N); wait $RBG; RBOUT=$(cat "/tmp/rb_conc_$$.out"); rm -f "/tmp/rb_conc_$$.out"
q "drop event trigger t_slow; drop function public.t_slow()" >/dev/null
P1=$(q "select count(*) from agency_payments")
SAVED=$(q "select count(*) from agency_payments where request_id = '77777777-7777-7777-7777-777777777777'")
ALLOC=$(q "select count(*) from agency_payment_allocations where request_id = '77777777-7777-7777-7777-777777777777'")
WAITED=$(python3 -c "print(f'{$T1 - $T0:.1f}')")
if ! echo "$RBOUT" | grep -q ERROR && [ "$(q "select count(*) from pg_proc where proname = 'record_agency_payment'")" = "0" ] \
   && { { [ "$SAVED" = "1" ] && [ "$ALLOC" = "1" ] && [ "$P1" = "$((P0 + 1))" ]; } || { [ "$SAVED" = "0" ] && [ "$ALLOC" = "0" ] && [ "$P1" = "$P0" ]; }; }; then
  if [ "$SAVED" = "1" ]; then ok "a payment arriving during the rollback waited ${WAITED} s for it, the rollback succeeded, then the payment was saved whole (payment + allocation)"
  else ok "a payment arriving during the rollback waited ${WAITED} s, the rollback succeeded, and the payment saved nothing (refused whole)"; fi
else bad "payment during rollback: rollback=[$(echo "$RBOUT" | grep ERROR | head -1)] saved=$SAVED alloc=$ALLOC payments $P0->$P1"; fi

for i in $(seq 1 $N); do "$PGBIN/dropdb" $CONN "t_rb_$i" 2>/dev/null; done
exit $FAIL
