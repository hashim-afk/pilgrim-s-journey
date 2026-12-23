#!/usr/bin/env bash
# The enquiry form's spam check (20261224 and 20261225), run by scripts/test-db.sh against a throwaway Postgres.
# $1 = psql connection options, $2 = Postgres bin folder.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; CONN="$1"; PGBIN="$2"; DB=t_enqcheck; FAIL=0
q() { psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d $DB -c "$1" 2>&1; }
ok() { echo "ok - $1"; }; bad() { echo "FAILED: $1"; FAIL=1; }
is() { [ "$2" = "$3" ] && ok "$1" || bad "$1 (got: $2)"; }
has() { [[ "$2" == *"$3"* ]] && ok "$1" || bad "$1 (got: $2)"; }
"$PGBIN/createdb" $CONN $DB
psql -X -q -v ON_ERROR_STOP=1 $CONN -d $DB >/dev/null <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema extensions; create extension pgcrypto schema extensions;
grant usage on schema public, extensions to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated; -- as Supabase does
-- As on production (read 2026-12-23).
create table public.enquiries (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120), phone text not null check (char_length(phone) between 5 and 40),
  package text check (char_length(package) <= 120), travellers int check (travellers between 1 and 500),
  preferred_month text check (char_length(preferred_month) <= 80), message text check (char_length(message) <= 2000),
  language text check (language in ('en', 'ur')), status text not null default 'new', admin_note text);
alter table public.enquiries enable row level security;
create policy "Visitors can submit enquiries" on public.enquiries for insert to anon, authenticated
  with check (status = 'new' and admin_note is null);
SQL
DIRECT="set role anon; insert into enquiries (name, phone) values ('Direct', '03001112223')"
has "step 2 refuses to run before step 1" "$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d $DB -f "$ROOT/supabase/migrations/20261225_enquiry_check_required.sql" 2>&1)" "STOP"
apply() { psql -X -q -v ON_ERROR_STOP=1 $CONN -d $DB -f "$ROOT/supabase/$1" >/dev/null 2>&1; }
apply migrations/20261224_enquiry_check.sql || bad "step 1 applies"
S=$(q "select encode(secret,'hex') from enquiry_check_secret")
apply migrations/20261224_enquiry_check.sql && is "step 1 applies twice and keeps its secret" "$(q "select encode(secret,'hex') from enquiry_check_secret")" "$S"
is "after step 1 the old form still saves" "$(q "$DIRECT")" ""
apply migrations/20261225_enquiry_check_required.sql || bad "step 2 applies"
has "after step 2 a direct insert is refused" "$(q "$DIRECT")" "row-level security"
has "visitors can't read the secret" "$(q "set role anon; select * from enquiry_check_secret")" "permission denied"
has "visitors can't clear used answers" "$(q "set role anon; delete from enquiry_checks_used")" "permission denied"

# Works the sum out like the browser does.
solved() { q "set role anon; create temp table ch as select enquiry_challenge() c; select (c || jsonb_build_object('number', n)) - 'max' from ch, generate_series(0, 50000) n where encode(sha256(convert_to((c->>'salt') || n, 'UTF8')), 'hex') = c->>'challenge'"; }
row() { echo "{\"id\":\"$1\",\"name\":\"${2-Bilal}\",\"phone\":\"0300-1112223\",\"package\":null,\"travellers\":3,\"preferred_month\":\"2027-01\",\"message\":null,\"language\":\"ur\",\"status\":\"booked\",\"admin_note\":\"x\"}"; }
send() { q "set role anon; select submit_enquiry('$1', '$2')"; }
A=11111111-1111-4111-8111-111111111111; B=22222222-2222-4222-8222-222222222222
P=$(solved)
is "a solved check saves the enquiry" "$(send "$P" "$(row $A)")" ""
is "every field is kept; status and note are not the visitor's to set" "$(q "select name, phone, travellers, preferred_month, language, status, admin_note is null from enquiries where id='$A'")" "Bilal|0300-1112223|3|2027-01|ur|new|t"
has "the same answer doesn't work twice" "$(send "$P" "$(row $B)")" "enquiry_check_used"
is "the same enquiry sent again with a new answer counts as saved" "$(send "$(solved)" "$(row $A Changed)")" ""
is "and changes nothing" "$(q "select count(*), min(name) from enquiries where id='$A'")" "1|Bilal"
P=$(solved)
has "a wrong answer is refused" "$(send "$(q "select '$P'::jsonb || '{\"number\":50001}'")" "$(row $B)")" "enquiry_check_failed"
has "no answer is refused" "$(send "{}" "$(row $B)")" "enquiry_check_failed"
has "a null answer is refused" "$(q "set role anon; select submit_enquiry(null, '$(row $B)')")" "enquiry_check_failed"
has "a home-made challenge is refused" "$(send "$(q "select jsonb_build_object('salt','a.9999999999.','number',1,'signature','00','challenge',encode(sha256('a.9999999999.1'),'hex'))")" "$(row $B)")" "enquiry_check_failed"
OLD=$(q "select jsonb_build_object('salt',s,'number',1,'challenge',c,'signature',encode(extensions.hmac(convert_to(s||c,'UTF8'),k,'sha256'),'hex')) from (select 'a.1000.' s, encode(sha256('a.1000.1'),'hex') c, secret k from enquiry_check_secret) x")
has "an answer older than 30 minutes is refused" "$(send "$OLD" "$(row $B)")" "enquiry_check_expired"
has "the table's own limits still apply" "$(send "$P" "$(row $B '')")" "enquiries_name_check"
is "a refused enquiry doesn't use the answer up" "$(send "$P" "$(row $B)")" ""
apply rollback/20261225_rollback.sql && is "after the rollback a direct insert works again" "$(q "$DIRECT")" ""
exit $FAIL
