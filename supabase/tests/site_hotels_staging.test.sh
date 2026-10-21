#!/usr/bin/env bash
# Tests for applying migrations/20261018_site_hotels.sql to staging with rollout/20261018_record_history.sql, checked by
# checks/20261018_verify.sql. Called by scripts/test-db.sh with the connection options and the Postgres bin folder;
# throwaway local databases only.
set -uo pipefail
CONN="$1"; PGBIN="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$ROOT/supabase/migrations/20261018_site_hotels.sql"
HIST="$ROOT/supabase/rollout/20261018_record_history.sql"
VER="$ROOT/supabase/checks/20261018_verify.sql"
FAIL=0
ok() { echo "ok - $1"; }
bad() { echo "FAILED: $1"; [ -n "${2:-}" ] && echo "$2" | tail -8; FAIL=1; }
q() { psql -X -q -tA -v ON_ERROR_STOP=1 $CONN -d "$1" -c "$2"; }
# The verify script's pass/fail lines ("<check>|t" or "<check>|f"); its row-count lines end in a number instead.
checks() { psql -X -q -tA $CONN -d "$1" -f "$VER" 2>&1 | grep -E '\|(t|f)$'; }
NCHECKS=12
# $1 = db, $2 = "defaults" to give new public tables Supabase's current default grants (as read on staging and
# production on 2026-10-21), or "none" for the behaviour Supabase announced for existing projects from 2026-10-30.
newdb() {
  "$PGBIN/createdb" $CONN "$1"
  psql -X -q -v ON_ERROR_STOP=1 $CONN -d "$1" -f "$ROOT/supabase/tests/bootstrap.sql" >/dev/null
  q "$1" "create schema supabase_migrations;
          create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)" >/dev/null
  [ "$2" = "defaults" ] && q "$1" "alter default privileges in schema public grant all on tables to anon, authenticated" >/dev/null
  return 0
}
apply() { psql -X -q -v ON_ERROR_STOP=1 --single-transaction $CONN -d "$1" -f "$MIG" -f "$HIST" >/dev/null 2>&1; }

echo "# 20261018 site_hotels on staging: verify before, apply with history (twice), verify after"
newdb h_stage defaults
B=$(checks h_stage)
if [ "$(echo "$B" | grep -c '|f$')" = "$NCHECKS" ] && ! echo "$B" | grep -q '|t$'; then ok "verify: all $NCHECKS checks false before applying (none always true)"; else bad "verify before" "$B"; fi
if apply h_stage && apply h_stage; then ok "applies in one transaction with its history record, twice in a row"; else bad "apply"; fi
A=$(checks h_stage)
if [ "$(echo "$A" | grep -c '|t$')" = "$NCHECKS" ] && ! echo "$A" | grep -q '|f$'; then ok "verify: all $NCHECKS checks true after applying"; else bad "verify after" "$A"; fi
[ "$(q h_stage "select count(*) from public.site_hotels")" = "18" ] \
  && ok "the 18 hotels are seeded once (running it twice adds none)" || bad "seed count"
[ "$(q h_stage "select string_agg(version || ' ' || name, ',') from supabase_migrations.schema_migrations")" = "20261018102024 site_hotels" ] \
  && ok "history records exactly production's version and name: 20261018102024 site_hotels" || bad "history row"
[ "$(q h_stage "select count(*) from public.site_hotels where jsonb_array_length(images) > 0")" = "0" ] \
  && ok "no hotel has photos after the migration (production's photos were added by hand)" || bad "photos"
V0=$(q h_stage "select updated_at from public.site_hotels where name = 'KISWA TOWER'")
q h_stage "update public.site_hotels set distance_m = distance_m where name = 'KISWA TOWER'" >/dev/null
[ "$(q h_stage "select updated_at <> '$V0'::timestamptz from public.site_hotels where name = 'KISWA TOWER'")" = "t" ] \
  && ok "every save gives the hotel a new version (updated_at), which the app's version check relies on" || bad "trigger"

echo "# 20261018 table privileges: each one the app needs is checked on its own and a missing one is named"
# One table, then for each case: remove every table privilege from anon and authenticated, grant exactly the case's
# privileges, and compare the verify lines that are false with the expected ones. Throwaway local database only.
newdb h_priv none
apply h_priv
# $1 = case, $2 = grants to give, $3 = the false verify lines expected ("" = none), as a sorted, comma-separated list
priv_case() {
  q h_priv "revoke all on public.site_hotels from anon, authenticated; $2" >/dev/null
  local got
  got=$(checks h_priv | grep '|f$' | sed 's/|f$//' | sort | paste -sd, -)
  if [ "$got" = "$3" ]; then ok "privileges: $1"; else bad "privileges: $1 (expected false: '$3', got false: '$got')"; fi
}
A_SEL='grant: anon may SELECT (public Hotels page)'
U_SEL='grant: authenticated may SELECT'
U_INS='grant: authenticated may INSERT (add a hotel)'
U_UPD='grant: authenticated may UPDATE (save a hotel, photo clean-up fence)'
U_DEL='grant: authenticated may DELETE (delete a hotel)'
ALL_NEEDED='grant select on public.site_hotels to anon; grant select, insert, update, delete on public.site_hotels to authenticated;'
priv_case "exactly the required ones (no extras) pass" "$ALL_NEEDED" ""
priv_case "production's grants (all table rights for both roles) pass" \
  "grant all on public.site_hotels to anon, authenticated;" ""
priv_case "authenticated with SELECT only: INSERT, UPDATE and DELETE are each reported missing" \
  "grant select on public.site_hotels to anon, authenticated;" \
  "$(printf '%s\n' "$U_DEL" "$U_INS" "$U_UPD" | sort | paste -sd, -)"
priv_case "only INSERT missing is detected" \
  "grant select on public.site_hotels to anon; grant select, update, delete on public.site_hotels to authenticated;" "$U_INS"
priv_case "only UPDATE missing is detected" \
  "grant select on public.site_hotels to anon; grant select, insert, delete on public.site_hotels to authenticated;" "$U_UPD"
priv_case "only DELETE missing is detected" \
  "grant select on public.site_hotels to anon; grant select, insert, update on public.site_hotels to authenticated;" "$U_DEL"
priv_case "only authenticated SELECT missing is detected" \
  "grant select on public.site_hotels to anon; grant insert, update, delete on public.site_hotels to authenticated;" "$U_SEL"
priv_case "visitors unable to read the public page is detected" \
  "grant select, insert, update, delete on public.site_hotels to authenticated;" "$A_SEL"
priv_case "no grants at all (Supabase's behaviour for new tables from 2026-10-30): all five reported" "" \
  "$(printf '%s\n' "$A_SEL" "$U_SEL" "$U_INS" "$U_UPD" "$U_DEL" | sort | paste -sd, -)"
# The old combined check, kept only to show why it was replaced: it passed with SELECT alone.
q h_priv "revoke all on public.site_hotels from anon, authenticated; grant select on public.site_hotels to anon, authenticated;" >/dev/null
[ "$(q h_priv "select has_table_privilege('authenticated', 'public.site_hotels', 'select,insert,update,delete')")" = "t" ] \
  && ok "regression guard: the old combined check would have passed with SELECT only (any-of), the new one does not" \
  || bad "combined-check behaviour"

[ "$FAIL" = "0" ] || exit 1
