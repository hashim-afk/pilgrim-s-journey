#!/usr/bin/env bash
# Payments and invoice edits arriving at the same moment. Usage: concurrency.test.sh "<psql connection args>"
# Each case starts several separate database sessions in parallel and checks the end state.
set -uo pipefail
PSQL="psql -X -q -v ON_ERROR_STOP=1 $1"
ADMIN="select set_config('request.jwt.claims', '{\"email\":\"admin@example.com\"}', false);"
FAIL=0
ok() { echo "ok - $1"; }
bad() { echo "FAILED: $1"; FAIL=1; }
q() { $PSQL -tA -c "$1"; }

q "insert into admin_emails values ('admin@example.com') on conflict do nothing" >/dev/null
inv() { q "insert into invoices (id, customer_name, items) values ('$1', 'Race', '[{\"description\":\"x\",\"qty\":1,\"unit_price\":$2}]')" >/dev/null; }

# 1. Session A holds the invoice lock for 2 s; B arrives meanwhile with a payment that fits on its own.
inv 00000000-0000-0000-0000-0000000000d1 100000
( $PSQL -c "begin; insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000d1', 60000); select pg_sleep(2); commit;" >/dev/null ) &
A=$!; sleep 0.5
B_OUT=$($PSQL -c "insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000d1', 60000)" 2>&1); B=$?
wait $A
[ "$B" -ne 0 ] && [ "$(q "select count(*) from invoice_payments where invoice_id='00000000-0000-0000-0000-0000000000d1'")" = "1" ] && echo "$B_OUT" | grep -q "PKR 40,000" \
  && ok "two payments that each fit but together exceed: the second waited, then was refused (PKR 40,000 left)" || bad "two-payment race: $B_OUT"

# 2. Ten payments of 20,000 at once on a 100,000 invoice through record_invoice_payment(): exactly five succeed.
inv 00000000-0000-0000-0000-0000000000d2 100000
for i in $(seq 1 10); do
  ( $PSQL -c "$ADMIN select record_invoice_payment('00000000-0000-0000-0000-0000000000d2', 20000, null, 'cash', '', gen_random_uuid());" >/dev/null 2>&1 ) &
done; wait
N=$(q "select count(*) from invoice_payments where invoice_id='00000000-0000-0000-0000-0000000000d2'")
SUM=$(q "select sum(amount)::int from invoice_payments where invoice_id='00000000-0000-0000-0000-0000000000d2'")
[ "$N" = "5" ] && [ "$SUM" = "100000" ] && ok "ten payments at once: exactly five saved, total PKR 100,000, never more" || bad "ten at once saved $N totalling $SUM"

# 3. The same submission sent five times at once (double clicks, retries): one payment, one receipt.
inv 00000000-0000-0000-0000-0000000000d3 100000
for i in $(seq 1 5); do
  ( $PSQL -c "$ADMIN select record_invoice_payment('00000000-0000-0000-0000-0000000000d3', 30000, null, 'cash', '', '77777777-7777-7777-7777-777777777777');" >/dev/null 2>&1 ) &
done; wait
N=$(q "select count(*) from invoice_payments where invoice_id='00000000-0000-0000-0000-0000000000d3'")
[ "$N" = "1" ] && ok "the same request five times at once: one payment saved" || bad "duplicate requests saved $N payments"

# 4. A payment and an invoice edit that lowers the total, at the same moment: paid never ends up above the total.
inv 00000000-0000-0000-0000-0000000000d4 100000
( $PSQL -c "begin; insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000d4', 90000); select pg_sleep(1.5); commit;" >/dev/null 2>&1 ) &
A=$!; sleep 0.4
E_OUT=$($PSQL -c "update invoices set discount = 20000 where id = '00000000-0000-0000-0000-0000000000d4'" 2>&1); E=$?
wait $A
TOTAL=$(q "select total::int from invoices where id='00000000-0000-0000-0000-0000000000d4'")
PAID=$(q "select coalesce(sum(amount),0)::int from invoice_payments where invoice_id='00000000-0000-0000-0000-0000000000d4'")
[ "$E" -ne 0 ] && [ "$TOTAL" = "100000" ] && [ "$PAID" = "90000" ] && echo "$E_OUT" | grep -q "less than the PKR 90,000" \
  && ok "payment racing an edit that lowers the total: the edit waited, then was refused" || bad "payment vs edit: total=$TOTAL paid=$PAID $E_OUT"

# 5. A payment that fails part-way inside a transaction leaves nothing behind.
inv 00000000-0000-0000-0000-0000000000d5 100000
$PSQL -c "begin; insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000d5', 50000); insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000d5', 60000); commit;" >/dev/null 2>&1
N=$(q "select count(*) from invoice_payments where invoice_id='00000000-0000-0000-0000-0000000000d5'")
[ "$N" = "0" ] && ok "a transaction that fails part-way rolls back completely" || bad "partial transaction left $N payments"

exit $FAIL
