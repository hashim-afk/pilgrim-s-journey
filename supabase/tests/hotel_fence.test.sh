#!/usr/bin/env bash
# Hotels: the version check on saves and the clean-up "fence", under real PostgreSQL concurrency, against the real
# migrations/20261018_site_hotels.sql (its updated_at trigger and row-level security).
# Usage: hotel_fence.test.sh "<psql connection args incl. -d>" – a throwaway local database only.
#
# Every write is run the way PostgREST runs an admin's PATCH: one transaction, role authenticated with the admin's JWT
# claims, one UPDATE … WHERE id = … AND updated_at = <version the form loaded> RETURNING.
#   save  = the admin's (possibly late) save that adds photo U
#   fence = the clean-up's guarded no-op: set cover to the value just read, WHERE updated_at = <version just read>
set -uo pipefail
PSQL="psql -X -q -v ON_ERROR_STOP=1 $1"
FAIL=0
ok() { echo "ok - $1"; }
bad() { echo "FAILED: $1"; FAIL=1; }
q() { $PSQL -tA -c "$1"; }
ADMIN="set local role authenticated; select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"email\":\"admin@example.com\"}', true);"
# One admin write in its own transaction; prints the number of rows it changed.
as_admin() { $PSQL -tA -c "begin; $ADMIN" -c "with w as ($1 returning 1) select count(*) from w" -c "commit;" | tail -1; }
# The same, but it holds its row lock for 2 seconds before ending with $2 (commit or rollback).
as_admin_slow() { $PSQL -tA -c "begin; $ADMIN" -c "$1" -c "select pg_sleep(2)" -c "$2;" >/dev/null 2>&1; }
H=00000000-0000-0000-0000-0000000f0e01
X='{"path":"hotels/'$H'/x.jpg","url":"x"}'
U='{"path":"hotels/'$H'/u.jpg","url":"u"}'
reset() {
  q "delete from public.site_hotels where id = '$H';
     insert into public.site_hotels (id, name, city, images, cover) values ('$H', 'Fence Test', 'makkah', '[$X]', 'hotels/$H/x.jpg');" >/dev/null
  V0=$(q "select to_json(updated_at) #>> '{}' from public.site_hotels where id = '$H'")
}
save() { echo "update public.site_hotels set images = '[$X,$U]' where id = '$H' and updated_at = '$1'"; }
fence() { echo "update public.site_hotels set cover = 'hotels/$H/x.jpg' where id = '$H' and updated_at = '$1'"; }
has_u() { q "select images::text like '%u.jpg%' from public.site_hotels where id = '$H'"; }
version() { q "select to_json(updated_at) #>> '{}' from public.site_hotels where id = '$H'"; }

q "insert into public.admin_emails values ('admin@example.com') on conflict do nothing" >/dev/null

# Sanity: the admin can save with the right version, and the version the app reads back matches exactly.
reset
[ "$(q "select updated_at = '$V0'::timestamptz from public.site_hotels where id = '$H'")" = "t" ] \
  && ok "the version as the app receives it (JSON text) matches the stored one exactly" || bad "version round trip"
[ "$(as_admin "$(save "$V0")")" = "1" ] && ok "a save with the current version changes the hotel" || bad "plain save"
[ "$(version)" != "$V0" ] && ok "every save gives the hotel a new version (trigger)" || bad "version not bumped"

# A. The fence runs first; the original save arrives afterwards: it changes nothing.
reset
[ "$(as_admin "$(fence "$V0")")" = "1" ] && ok "A: the fence succeeds on the current version" || bad "A: fence"
V1=$(version); [ "$V1" != "$V0" ] && ok "A: the fence moves the hotel to a new version" || bad "A: fence version"
[ "$(as_admin "$(save "$V0")")" = "0" ] && [ "$(has_u)" = "f" ] \
  && ok "A: the late save (older version) changes nothing and never references U" || bad "A: late save landed"

# B. The original save already holds the row and commits while the fence waits: the fence fails (nothing is removed).
reset
( as_admin_slow "$(save "$V0")" commit ) & sleep 0.5
R=$(as_admin "$(fence "$V0")"); wait
[ "$R" = "0" ] && [ "$(has_u)" = "t" ] \
  && ok "B: a save that commits while the fence waits makes the fence fail; the hotel references U, so U is kept" \
  || bad "B: fence=$R has_u=$(has_u)"

# C. The fence holds the row; the original save arrives during it and waits: after the fence commits the save changes nothing.
reset
( as_admin_slow "$(fence "$V0")" commit ) & sleep 0.5
R=$(as_admin "$(save "$V0")"); wait
[ "$R" = "0" ] && [ "$(has_u)" = "f" ] \
  && ok "C: a save that waits behind the fence is re-checked after it and changes nothing" || bad "C: save=$R has_u=$(has_u)"

# D. The original save holds the row but is rolled back: the waiting fence then succeeds.
reset
( as_admin_slow "$(save "$V0")" rollback ) & sleep 0.5
R=$(as_admin "$(fence "$V0")"); wait
[ "$R" = "1" ] && [ "$(has_u)" = "f" ] && ok "D: if the save is rolled back, the waiting fence succeeds" || bad "D: fence=$R"

# E. After a successful fence no save guarded by ANY earlier version can land, but a form opened after it can.
reset
as_admin "$(fence "$V0")" >/dev/null; V1=$(version)
[ "$(as_admin "$(save "$V0")")" = "0" ] && [ "$(as_admin "$(save "$V1")")" = "1" ] \
  && ok "E: only a form opened after the fence (its version) can save" || bad "E"

# F. The fence changes nothing but the version: same name, city, photos, cover, order and created date.
reset
BEFORE=$(q "select jsonb_build_array(name, city, category, distance_m, shuttle, images, cover, sort_order, created_at)::text from public.site_hotels where id = '$H'")
as_admin "$(fence "$V0")" >/dev/null
[ "$(q "select jsonb_build_array(name, city, category, distance_m, shuttle, images, cover, sort_order, created_at)::text from public.site_hotels where id = '$H'")" = "$BEFORE" ] \
  && ok "F: the fence changes no hotel detail, only its version" || bad "F: fence changed data"

# G. Not an admin: the guarded update changes no row (row-level security), and the version stays the same.
reset
NA=$($PSQL -tA -c "begin; set local role authenticated; select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"email\":\"someone@example.com\"}', true);" \
  -c "with w as ($(save "$V0") returning 1) select count(*) from w" -c "commit;" | tail -1)
[ "$NA" = "0" ] && [ "$(version)" = "$V0" ] \
  && ok "G: a refused (non-admin) save changes no row and leaves the version as it was" || bad "G: $NA"

q "delete from public.site_hotels where id = '$H'" >/dev/null
[ "$FAIL" = "0" ] || exit 1
