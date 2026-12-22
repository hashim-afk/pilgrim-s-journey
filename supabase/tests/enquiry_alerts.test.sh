#!/usr/bin/env bash
# Tests for migrations/20261222_enquiry_alerts.sql and its rollback. Called by scripts/test-db.sh with the connection
# options and the Postgres bin folder; uses only a throwaway local database. pg_net is replaced by a stand-in that
# records each request, so nothing is ever sent.
set -uo pipefail
CONN="$1"; PGBIN="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DB=t_alerts
FAIL=0
check() { if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "FAILED: $1 (expected '$3', got '$2')"; FAIL=1; fi; }
q() { psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d $DB -c "$1" 2>&1; }
file() { psql -X -q -v ON_ERROR_STOP=1 $CONN -d $DB -f "$1" 2>&1 | grep ERROR; }
# As the website does it: an anonymous visitor, choosing the id, asking for nothing back.
enquire() { q "set role anon; insert into public.enquiries (id, name, phone) values ('$1', 'Visitor', '03001234567')"; }
id() { printf '00000000-0000-4000-8000-%012d' "$1"; }

"$PGBIN/createdb" $CONN $DB
file "$ROOT/supabase/tests/bootstrap.sql"
q "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if; end \$\$;
   grant usage on schema public to anon, authenticated, service_role;
   create table public.enquiries (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
     name text not null, phone text not null, status text not null default 'new', admin_note text);
   alter table public.enquiries enable row level security;
   create policy v on public.enquiries for insert to anon with check (status = 'new' and admin_note is null);
   grant insert on public.enquiries to anon;
   create schema net; create table net.sent (url text, body jsonb);
   create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
     timeout_milliseconds int default 2000) returns bigint language sql as 'insert into net.sent values (\$1, \$2); select 1::bigint';" >/dev/null
check "applies, twice" "$(file "$ROOT/supabase/migrations/20261222_enquiry_alerts.sql"; file "$ROOT/supabase/migrations/20261222_enquiry_alerts.sql")" ""

enquire "$(id 1)" >/dev/null
check "no settings: the enquiry is saved and nothing is requested" "$(q "select (select count(*) from enquiries), (select count(*) from net.sent), (select count(*) from enquiry_alerts)")" "1|0|0"

q "insert into enquiry_alert_settings (recipient, function_url) values ('office@example.com', 'https://abc.supabase.co/functions/v1/enquiry-alert')" >/dev/null
enquire "$(id 2)" >/dev/null
check "a visitor's enquiry requests one alert, carrying only its id" "$(q "select url, body from net.sent")" "https://abc.supabase.co/functions/v1/enquiry-alert|{\"enquiry_id\": \"$(id 2)\"}"
enquire "$(id 2)" >/dev/null
check "a repeat of the same enquiry requests nothing more" "$(q "select count(*) from net.sent")" "1"
check "an update requests nothing" "$(q "update enquiries set status = 'contacted'; select count(*) from net.sent")" "1"

for t in enquiry_alerts enquiry_alert_settings; do for r in anon authenticated; do
  check "$r can't read $t" "$(q "set role $r; select * from $t" | grep -c 'permission denied')" "1"
done; done
check "the Edge Function's role can read the recipient and claim an alert" "$(q "set role service_role; update enquiry_alerts set attempted_at = now() where enquiry_id = '$(id 2)' returning (select recipient from enquiry_alert_settings)")" "office@example.com"

for i in $(seq 3 33); do enquire "$(id "$i")" >/dev/null; done
check "30 alerts an hour, then a pause; every enquiry is saved" "$(q "select (select count(*) from net.sent), (select count(*) from enquiry_alerts where status = 'paused'), (select count(*) from enquiries)")" "30|2|33"
check "only the 30th says alerts are pausing" "$(q "select enquiry_id from enquiry_alerts where last_before_pause")" "$(id 31)"
q "update enquiry_alerts set created_at = now() - interval '2 hours'" >/dev/null
enquire "$(id 40)" >/dev/null
check "alerts resume once the hour has passed" "$(q "select count(*) from net.sent")" "31"

q "drop function net.http_post(text, jsonb, jsonb, jsonb, int)" >/dev/null
enquire "$(id 50)" >/dev/null
check "if pg_net is broken, the enquiry is still saved" "$(q "select count(*) from enquiries where id = '$(id 50)'")" "1"
check "deleting an enquiry removes its alert" "$(q "delete from enquiries where id = '$(id 2)'; select count(*) from enquiry_alerts where enquiry_id = '$(id 2)'")" "0"
N=$(q "select count(*) from enquiries")
check "rollback removes everything it added and keeps every enquiry" "$(file "$ROOT/supabase/rollback/20261222_rollback.sql"; q "select to_regclass('enquiry_alerts') is null and to_regclass('enquiry_alert_settings') is null and to_regproc('enquiries_send_alert') is null, count(*) from enquiries")" "t|$N"
exit $FAIL
