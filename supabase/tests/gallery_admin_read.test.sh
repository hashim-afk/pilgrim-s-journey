#!/usr/bin/env bash
# Tests for migrations/20261020_gallery_admin_read.sql and its pre-flight, verify and rollback scripts.
# Called by scripts/test-db.sh with the connection options and the Postgres bin folder; uses only throwaway local
# databases. Removals are run the way Supabase Storage runs them: as the signed-in user (role + JWT claims), deleting
# the storage.objects rows of the named files and returning the rows actually deleted.
set -uo pipefail
CONN="$1"; PGBIN="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$ROOT/supabase/migrations/20261020_gallery_admin_read.sql"
HIST="$ROOT/supabase/rollout/20261020_record_history.sql"
PRE="$ROOT/supabase/checks/20261020_preflight.sql"
VER="$ROOT/supabase/checks/20261020_verify.sql"
RB="$ROOT/supabase/rollback/20261020_rollback.sql"
FAIL=0
ok() { echo "ok - $1"; }
bad() { echo "FAILED: $1"; [ -n "${2:-}" ] && echo "$2" | tail -5; FAIL=1; }
check() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected '$3', got '$2')"; fi; }
q() { psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d "$1" -c "$2"; }
# Run SQL as a visitor (anon), a signed-in non-admin (user) or a signed-in admin (admin), in its own transaction.
as() {
  local db=$1 who=$2 sql=$3 role=authenticated claims
  case "$who" in
    admin) claims='{"role":"authenticated","email":"admin@example.com"}' ;;
    user) claims='{"role":"authenticated","email":"someone@example.com"}' ;;
    anon) claims='{"role":"anon"}'; role=anon ;;
  esac
  psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d "$db" <<SQL
begin;
do \$\$ begin perform set_config('request.jwt.claims', '$claims', true); end \$\$;
set local role $role;
$sql;
commit;
SQL
}
visible() { as "$1" "$2" "select count(*) from storage.objects where bucket_id = '$3'"; }
# Supabase Storage's removal of one file: returns the names it really deleted.
remove() { as "$1" "$2" "delete from storage.objects where bucket_id = '$3' and name = any (array['$4']) returning name"; }
stored() { q "$1" "select count(*) from storage.objects where bucket_id = '$2' and name = '$3'"; }
newdb() {
  "$PGBIN/createdb" $CONN "$1"
  psql -X -q -v ON_ERROR_STOP=1 $CONN -d "$1" -f "$ROOT/supabase/tests/bootstrap.sql" -f "$ROOT/supabase/tests/storage_bootstrap.sql" >/dev/null
  q "$1" "insert into public.admin_emails values ('admin@example.com') on conflict do nothing;
          insert into storage.buckets (id, name, public) values ('other', 'other', false);
          insert into storage.objects (bucket_id, name) values ('gallery', 'a.jpg'), ('gallery', 'b.jpg'),
            ('gallery', 'hotels/h1/front.jpg'), ('gallery', 'posters/nov.jpg'), ('proofs', 'p1.pdf'), ('other', 'o.jpg');
          create schema supabase_migrations;
          create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);" >/dev/null
}
apply() { psql -X -q -v ON_ERROR_STOP=1 --single-transaction $CONN -d "$1" -f "$MIG" -f "$HIST" >/dev/null 2>&1; }

echo "# 20261020 before the migration: the problem it fixes"
newdb g_before
check "an admin sees none of the 4 gallery files" "$(visible g_before admin gallery)" "0"
check "an admin's removal of a gallery file answers with nothing removed" "$(remove g_before admin gallery a.jpg)" ""
check "... and the file is still there (the silent no-op seen on staging)" "$(stored g_before gallery a.jpg)" "1"
check "control: an admin does see the proofs file (that bucket has a read policy)" "$(visible g_before admin proofs)" "1"

echo "# 20261020 pre-flight"
PF=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d g_before -f "$PRE" 2>&1 || true)
if echo "$PF" | grep -q 'pre-flight part A passed' && ! echo "$PF" | grep -q ERROR; then ok "pre-flight passes on the current policies"; else bad "pre-flight on the current policies" "$PF"; fi
NV=$(psql -X -q -tA $CONN -d g_before -f "$VER" 2>&1 | grep -E '\|(t|f)$' | head -6)
if [ "$(echo "$NV" | grep -c '|f$')" = "6" ] && ! echo "$NV" | grep -q '|t$'; then ok "verify: all 6 checks false before applying (none always true)"; else bad "verify before applying" "$NV"; fi
n=0
while IFS='|' read -r what break expect; do
  n=$((n+1)); newdb "g_pre_$n"; q "g_pre_$n" "$break" >/dev/null 2>&1
  PF=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d "g_pre_$n" -f "$PRE" 2>&1 || true)
  if echo "$PF" | grep -q 'PRE-FLIGHT FAILED' && echo "$PF" | grep -qF "$expect" && ! echo "$PF" | grep -q 'part A passed'; then
    ok "pre-flight stops: $what"; else bad "pre-flight did not stop for: $what" "$PF"; fi
done <<'CASES'
no gallery bucket|delete from storage.objects where bucket_id = 'gallery'; delete from storage.buckets where id = 'gallery'|public bucket "gallery"
gallery bucket not public|update storage.buckets set public = false where id = 'gallery'|public bucket "gallery"
row-level security off on storage.objects|alter table storage.objects disable row level security|row-level security on storage.objects
no is_admin()|drop function public.is_admin() cascade|function public.is_admin()
the gallery delete policy is missing|drop policy "Admins can delete gallery photos" on storage.objects|policy "Admins can delete gallery photos" (DELETE)
another policy already lets someone read gallery files|create policy "anyone lists gallery" on storage.objects for select using (bucket_id = 'gallery')|no other read policy covering gallery
a read policy with no bucket condition|create policy "read everything" on storage.objects for select to authenticated using (true)|no other read policy covering gallery
CASES

echo "# 20261020 pre-flight run by a role that does NOT own storage.objects (as postgres on Supabase)"
# On Supabase, storage.objects belongs to supabase_storage_admin; postgres may still manage its policies because the
# supautils extension lists it in supautils.policy_grants. Here: a plain role (not owner, not superuser), with the
# supautils settings set for the session (preload libraries + policy_grants), case by case.
newdb g_pf
q g_pf "do \$\$ begin
          if not exists (select 1 from pg_roles where rolname = 'pf_runner') then create role pf_runner nologin; end if;
          if not exists (select 1 from pg_roles where rolname = 'pf_member') then create role pf_member nologin; end if;
        end \$\$;
        alter role pf_runner bypassrls; alter role pf_member bypassrls; -- like postgres on Supabase: not superuser, bypasses RLS
        grant usage on schema storage to pf_runner, pf_member;
        grant select on storage.buckets, storage.objects to pf_runner, pf_member;
        grant pg_read_all_settings to pf_runner, pf_member;
        grant postgres to pf_member;" >/dev/null
# $1 = role, $2 = session_preload_libraries ('-' = leave unset), $3 = supautils.policy_grants ('-' = leave unset)
pf_as() {
  local args=()
  [ "$2" != "-" ] && args+=(-c "set session_preload_libraries = '$2'")
  [ "$3" != "-" ] && args+=(-c "set supautils.policy_grants = '$3'")
  psql -X -q -v ON_ERROR_STOP=1 $CONN -d g_pf "${args[@]}" -c "set role $1" -f "$PRE" 2>&1 || true
}
GOOD='{"pf_runner":["storage.buckets","storage.objects"],"someone_else":["auth.users"]}'
PF=$(pf_as pf_runner supautils "$GOOD")
if echo "$PF" | grep -q 'pre-flight part A passed' && ! echo "$PF" | grep -q ERROR; then
  ok "non-owner: passes when supautils is loaded and policy_grants lists storage.objects for it"; else bad "non-owner with policy_grants" "$PF"; fi
PF=$(pf_as pf_member - -)
if echo "$PF" | grep -q 'pre-flight part A passed' && ! echo "$PF" | grep -q ERROR; then
  ok "a member of the owner role passes without supautils"; else bad "member of owner" "$PF"; fi
m=0
while IFS='|' read -r what preload grants expect; do
  m=$((m+1))
  PF=$(pf_as pf_runner "$preload" "$grants")
  if echo "$PF" | grep -q 'PRE-FLIGHT FAILED' && echo "$PF" | grep -qF "$expect" && ! echo "$PF" | grep -q 'part A passed'; then
    ok "non-owner pre-flight stops: $what"; else bad "non-owner pre-flight did not stop for: $what" "$PF"; fi
done <<'CASES'
policy_grants lists other tables only|supautils|{"pf_runner":["storage.buckets"]}|may not create policies on storage.objects (not its owner, and supautils.policy_grants does not list storage.objects for it)
policy_grants lists storage.objects for another role only|supautils|{"postgres":["storage.objects"]}|may not create policies on storage.objects
the role's entry is not a list|supautils|{"pf_runner":"storage.objects"}|may not create policies on storage.objects
policy_grants is not valid JSON|supautils|not json|supautils.policy_grants is not a JSON object (cannot verify)
policy_grants is a JSON list, not an object|supautils|["storage.objects"]|supautils.policy_grants is not a JSON object (cannot verify)
policy_grants is empty|supautils||supautils.policy_grants is not set (cannot verify)
policy_grants is not set at all|supautils|-|supautils.policy_grants is not set (cannot verify)
supautils is not loaded, even with a matching policy_grants|-|{"pf_runner":["storage.objects"]}|supautils extension that could allow it to manage its policies is not loaded (cannot verify)
CASES

echo "# 20261020 apply (one transaction, twice) and verify"
newdb g_after
BEFORE_OTHERS=$(q g_after "select string_agg(policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), ',' order by policyname) from pg_policies where schemaname = 'storage'")
if apply g_after && apply g_after; then ok "applies in one transaction, twice in a row"; else bad "apply"; fi
check "exactly one policy of that name" "$(q g_after "select count(*) from pg_policies where policyname = 'Admins can read gallery photos'")" "1"
check "recorded once in the migration history" "$(q g_after "select count(*) from supabase_migrations.schema_migrations where version = '20261020000001'")" "1"
check "the existing policies are unchanged" \
  "$(q g_after "select string_agg(policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), ',' order by policyname) from pg_policies where schemaname = 'storage' and policyname <> 'Admins can read gallery photos'")" "$BEFORE_OTHERS"
check "no file was added or removed by applying" "$(q g_after "select count(*) from storage.objects")" "6"
AV=$(psql -X -q -tA $CONN -d g_after -f "$VER" 2>&1 | grep -E '\|(t|f)$' | head -6)
if [ "$(echo "$AV" | grep -c '|t$')" = "6" ]; then ok "verify: all 6 checks true after applying"; else bad "verify after applying" "$AV"; fi

echo "# 20261020 after the migration: who can see and remove what"
check "an admin sees all 4 gallery files" "$(visible g_after admin gallery)" "4"
check "an admin's removal names the file it removed" "$(remove g_after admin gallery a.jpg)" "a.jpg"
check "... the file is gone" "$(stored g_after gallery a.jpg)" "0"
check "... and only that file: the other gallery files are still there" "$(q g_after "select count(*) from storage.objects where bucket_id = 'gallery'")" "3"
check "a removal of a missing file still answers with nothing removed (reported as not confirmed)" "$(remove g_after admin gallery never-uploaded.jpg)" ""
check "a signed-in non-admin sees no gallery files" "$(visible g_after user gallery)" "0"
check "a signed-in non-admin's removal removes nothing" "$(remove g_after user gallery b.jpg)" ""
check "a visitor (anon) sees no gallery files" "$(visible g_after anon gallery)" "0"
check "a visitor's removal removes nothing" "$(remove g_after anon gallery b.jpg)" ""
check "... b.jpg is still there" "$(stored g_after gallery b.jpg)" "1"
check "an admin still cannot see files in other private buckets" "$(visible g_after admin other)" "0"
check "proofs unchanged: an admin sees the proofs file" "$(visible g_after admin proofs)" "1"
check "proofs unchanged: a non-admin sees none" "$(visible g_after user proofs)" "0"
UP=$(as g_after admin "insert into storage.objects (bucket_id, name) values ('gallery', 'new.jpg') returning name" 2>&1)
check "uploads by an admin still work" "$UP" "new.jpg"
NU=$(as g_after user "insert into storage.objects (bucket_id, name) values ('gallery', 'x.jpg')" 2>&1 || true)
if echo "$NU" | grep -q 'row-level security'; then ok "uploads by a non-admin are still refused"; else bad "non-admin upload" "$NU"; fi

echo "# 20261020 rollback"
RBOUT=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d g_after -f "$RB" 2>&1)
if echo "$RBOUT" | grep -q 'rollback checks passed' && ! echo "$RBOUT" | grep -q ERROR; then ok "rollback runs and its checks pass"; else bad "rollback" "$RBOUT"; fi
check "rollback removed the policy" "$(q g_after "select count(*) from pg_policies where policyname = 'Admins can read gallery photos'")" "0"
check "rollback removed the history row" "$(q g_after "select count(*) from supabase_migrations.schema_migrations where version = '20261020000001'")" "0"
check "rollback left the other policies exactly as before" \
  "$(q g_after "select string_agg(policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), ',' order by policyname) from pg_policies where schemaname = 'storage'")" "$BEFORE_OTHERS"
check "rollback kept every file" "$(q g_after "select count(*) from storage.objects")" "6"
check "after rollback an admin again sees no gallery files" "$(visible g_after admin gallery)" "0"
TWICE=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d g_after -f "$RB" 2>&1 || true)
if echo "$TWICE" | grep -qF 'STOP (pre-check): history row 20261020000001 gallery_admin_read found 0 times'; then ok "rollback refuses to run a second time"; else bad "rollback ran twice" "$TWICE"; fi
if apply g_after && [ "$(visible g_after admin gallery)" = "4" ]; then ok "applies again after the rollback"; else bad "re-apply after rollback"; fi

echo "# 20261020 rollback refuses a hand-changed policy"
newdb g_hand; apply g_hand
q g_hand "drop policy \"Admins can read gallery photos\" on storage.objects;
          create policy \"Admins can read gallery photos\" on storage.objects for select to authenticated using (bucket_id = 'gallery')" >/dev/null
HAND=$(psql -X -q -v ON_ERROR_STOP=1 $CONN -d g_hand -f "$RB" 2>&1 || true)
if echo "$HAND" | grep -qF 'with the expected definition found 0 times' \
   && [ "$(q g_hand "select count(*) from pg_policies where policyname = 'Admins can read gallery photos'")" = "1" ]; then
  ok "rollback stops and changes nothing when the policy is not the migration's"; else bad "rollback with a hand-changed policy" "$HAND"; fi

[ "$FAIL" = "0" ] || exit 1
