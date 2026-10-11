#!/usr/bin/env bash
# Two payments saved at the same moment on one invoice: only one may get through.
# Usage: concurrency.test.sh "<psql connection args>"
set -euo pipefail
PSQL="psql -X -q -v ON_ERROR_STOP=1 $1"
$PSQL -c "insert into invoices (id, customer_name, items) values ('00000000-0000-0000-0000-0000000000d1', 'Race', '[{\"description\":\"x\",\"qty\":1,\"unit_price\":100000}]')"
# Session A takes the invoice lock and holds it for 2 seconds; session B starts while A is still open.
( $PSQL -c "begin; insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000d1', 60000); select pg_sleep(2); commit;" ) &
A=$!
sleep 0.5
set +e
B_OUT=$($PSQL -c "insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000d1', 60000)" 2>&1)
B_STATUS=$?
set -e
wait $A
COUNT=$($PSQL -tA -c "select count(*) from invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000000d1'")
if [ "$B_STATUS" -ne 0 ] && [ "$COUNT" = "1" ] && echo "$B_OUT" | grep -q "remaining balance of PKR 40,000"; then
  echo "ok - two payments at once: the second waited, then was refused (PKR 40,000 left)"
else
  echo "FAILED: concurrent payments (status=$B_STATUS count=$COUNT): $B_OUT"; exit 1
fi
