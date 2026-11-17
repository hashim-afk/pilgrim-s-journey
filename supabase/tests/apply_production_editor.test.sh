#!/usr/bin/env bash
# Throwaway local Postgres test of supabase/rollout/20261117_apply_production_editor.sql. Never connects to Supabase.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APPLY=$ROOT/supabase/rollout/20261117_apply_production_editor.sql
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
TMP=$(mktemp -d); PORT=54377
id pgtest >/dev/null 2>&1 || useradd -M pgtest; chown -R pgtest "$TMP"
runuser -u pgtest -- $PGBIN/initdb -D $TMP/data -U postgres -A trust >/dev/null
runuser -u pgtest -- $PGBIN/pg_ctl -D $TMP/data -o "-p $PORT -k $TMP -c listen_addresses=''" -w start >/dev/null
trap 'runuser -u pgtest -- $PGBIN/pg_ctl -D $TMP/data -m immediate stop >/dev/null 2>&1; rm -rf $TMP' EXIT
C="-h $TMP -p $PORT -U postgres"
mk() { # db, with_http_row
  $PGBIN/createdb $C $1
  psql -X -q -v ON_ERROR_STOP=1 $C -d $1 -f $ROOT/supabase/tests/bootstrap.sql >/dev/null
  psql -X -q -v ON_ERROR_STOP=1 $C -d $1 -c "create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);" >/dev/null
  [ "$2" = yes ] && psql -X -q $C -d $1 -c "insert into supabase_migrations.schema_migrations values ('20261018102042','enable_http_ext_temp',null)" >/dev/null
}
# local edition: same file with the expected numbers set to this throwaway database's (empty) contents
local_file() { sed -e "s/<> 27/<> 0/g; s/<> 17/<> 0/g; s/<> 16/<> 0/g; s/<> 15220800.00/<> 0/g; s/is distinct from 'KH-PV-2026-0017'/is distinct from null/g" $APPLY > $TMP/local.sql; chown pgtest $TMP/local.sql; }
q() { psql -X -q -t -A $C -d $1 -c "$2"; }
state() { q $1 "select (to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)') is not null)::text || '/' || (select count(*) from supabase_migrations.schema_migrations where version like '2026101%000%')"; }
local_file
echo "T1 success (whole file sent as ONE query, like the SQL editor):"
mk t1 yes; psql -X -t -A $C -d t1 -c "$(cat $TMP/local.sql)" 2>&1 | tail -1; echo "   state: $(state t1)  (expect true/3)"
for v in 20261012_verify 20261014_verify; do sed '1,4d' $ROOT/supabase/checks/editor/${v}_editor.sql > $TMP/v.sql; echo "   $v false rows: $(psql -X -t -A $C -d t1 -f $TMP/v.sql | grep -c "|f|") false, $(psql -X -t -A $C -d t1 -f $TMP/v.sql | grep -c "|t|") true"; done
echo "T2 not production (no http history row):"
mk t2 no; psql -X -t -A $C -d t2 -c "$(cat $TMP/local.sql)" 2>&1 | grep -o 'STOPPED[^.]*' ; echo "   state: $(state t2)  (expect false/0)"
echo "T3 run twice:"
psql -X -t -A $C -d t1 -c "$(cat $TMP/local.sql)" 2>&1 | grep -o 'STOPPED[^.]*'; echo "   state: $(state t1)  (expect true/3)"
echo "T4 counts differ (the real production numbers on this empty db) -> guard stops:"
mk t4 yes; psql -X -t -A $C -d t4 -c "$(cat $APPLY)" 2>&1 | grep -o 'STOPPED[^.]*'; echo "   state: $(state t4)  (expect false/0)"
echo "T5 failure at the final check undoes everything already applied:"
mk t5 yes; sed "s/where version in ('20261012000001', '20261012000002', '20261014000001')) = 3/where version in ('20261012000001', '20261012000002', '20261014000001')) = 4/" $TMP/local.sql > $TMP/t5.sql
psql -X -t -A $C -d t5 -c "$(cat $TMP/t5.sql)" 2>&1 | grep -o 'STOPPED[^.]*'; echo "   state: $(state t5)  (expect false/0)"
echo "   request_id column left behind: $(q t5 "select count(*) from information_schema.columns where table_name='invoice_payments' and column_name='request_id'") (expect 0)"
