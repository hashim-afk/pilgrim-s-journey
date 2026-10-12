#!/usr/bin/env bash
# Agency payments and advance allocations arriving at the same moment (migration 20261014).
# Usage: agency_concurrency.test.sh "<psql connection args>" – a throwaway local database only.
set -uo pipefail
PSQL="psql -X -q -v ON_ERROR_STOP=1 $1"
ADMIN="select set_config('request.jwt.claims', '{\"email\":\"admin@example.com\"}', false);"
FAIL=0
ok() { echo "ok - $1"; }
bad() { echo "FAILED: $1"; FAIL=1; }
q() { $PSQL -tA -c "$1"; }
AG=00000000-0000-0000-0000-00000000e001

q "insert into admin_emails values ('admin@example.com') on conflict do nothing" >/dev/null
q "insert into agencies (id, name) values ('$AG', 'Race Agency')" >/dev/null
bill() { q "insert into agency_bills (id, agency_id, source, description, amount) values ('$1', '$AG', 'manual', '$2', $3)" >/dev/null; }
line() { echo "[{\"bill_id\":\"$1\",\"amount\":$2}]"; }

# 1. Ten payments of 30,000 at once, each for the same 100,000 bill: exactly three are saved, never more than the bill.
B1=00000000-0000-0000-0000-00000000e101; bill $B1 'Race bill' 100000
for i in $(seq 1 10); do
  ( $PSQL -c "$ADMIN select record_agency_payment('$AG', null, 30000, 'bank', '', '', '', '$(line $B1 30000)', gen_random_uuid());" >/dev/null 2>&1 ) &
done; wait
N=$(q "select count(*) from agency_payment_allocations where bill_id = '$B1'")
SUM=$(q "select coalesce(sum(amount),0)::int from agency_payment_allocations where bill_id = '$B1'")
ORPHANS=$(q "select count(*) from agency_payments p where agency_id = '$AG' and not exists (select 1 from agency_payment_allocations a where a.payment_id = p.id)")
[ "$N" = "3" ] && [ "$SUM" = "90000" ] && [ "$ORPHANS" = "0" ] \
  && ok "ten payments at once on one bill: three saved (90,000), no overpayment, no payment left without its allocation" \
  || bad "ten at once: $N allocations totalling $SUM, $ORPHANS orphan payments"

# 2. The same submission five times at once: one payment, one voucher, one allocation.
B2=00000000-0000-0000-0000-00000000e102; bill $B2 'Retry bill' 100000
for i in $(seq 1 5); do
  ( $PSQL -c "$ADMIN select record_agency_payment('$AG', '2026-10-13', 40000, 'bank', 'R', '', 'x', '$(line $B2 40000)', '44444444-4444-4444-4444-444444444444');" >/dev/null 2>&1 ) &
done; wait
N=$(q "select count(*) from agency_payments where request_id = '44444444-4444-4444-4444-444444444444'")
A=$(q "select count(*) from agency_payment_allocations where bill_id = '$B2'")
[ "$N" = "1" ] && [ "$A" = "1" ] && ok "the same request five times at once: one payment, one allocation" || bad "duplicate requests: $N payments, $A allocations"

# 3. One advance of 50,000 allocated by two people at the same moment (30,000 each to different bills): only one fits.
B3=00000000-0000-0000-0000-00000000e103; bill $B3 'Bill A' 100000
B4=00000000-0000-0000-0000-00000000e104; bill $B4 'Bill B' 100000
PID=$(q "$ADMIN select record_agency_payment('$AG', null, 50000, 'bank', '', '', 'advance', '[]', gen_random_uuid()) ->> 'id'" | tail -1)
( $PSQL -c "$ADMIN select allocate_agency_advance('$PID', '$(line $B3 30000)', gen_random_uuid());" >/dev/null 2>&1 ) &
( $PSQL -c "$ADMIN select allocate_agency_advance('$PID', '$(line $B4 30000)', gen_random_uuid());" >/dev/null 2>&1 ) &
wait
SUM=$(q "select coalesce(sum(amount),0)::int from agency_payment_allocations where payment_id = '$PID'")
[ "$SUM" = "30000" ] && ok "one advance allocated twice at once: only one allocation fits (30,000 of 50,000), never more than the advance" \
  || bad "advance allocated twice: $SUM allocated of 50,000"

# 4. A payment and an advance allocation competing for the last 20,000 of one bill: only one gets it.
B5=00000000-0000-0000-0000-00000000e105; bill $B5 'Last 20k' 20000
PID2=$(q "$ADMIN select record_agency_payment('$AG', null, 20000, 'bank', '', '', 'advance 2', '[]', gen_random_uuid()) ->> 'id'" | tail -1)
( $PSQL -c "$ADMIN select record_agency_payment('$AG', null, 20000, 'bank', '', '', '', '$(line $B5 20000)', gen_random_uuid());" >/dev/null 2>&1 ) &
( $PSQL -c "$ADMIN select allocate_agency_advance('$PID2', '$(line $B5 20000)', gen_random_uuid());" >/dev/null 2>&1 ) &
wait
SUM=$(q "select coalesce(sum(amount),0)::int from agency_payment_allocations where bill_id = '$B5'")
[ "$SUM" = "20000" ] && ok "a new payment and an advance allocation racing for one bill: the bill is paid once, never twice" \
  || bad "bill race: $SUM allocated to a 20,000 bill"

exit $FAIL
