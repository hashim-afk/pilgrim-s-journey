# Hotels table on staging (2026-10-21) — PREPARED, NOT APPLIED

Status: nothing applied. Each step that changes staging needs its own explicit approval. Production is not touched:
it already has this migration (applied 18 Oct 2026).

## What production has (read-only, 2026-10-21)

- History row `20261018102024 site_hotels` (with the SQL it ran), then `20261018102042 enable_http_ext_temp`, which is
  not in this repository; the `http` extension is still installed on production.
- The SQL production recorded is shorter than `supabase/migrations/20261018_site_hotels.sql` and has no seed insert:
  the 18 hotels were inserted separately and not recorded. The resulting table is identical to what this file creates
  (columns, checks, indexes, trigger, trigger function, row-level security, both policies), and the 18 hotels match the
  file's seed exactly (name, city, category, distance, shuttle, order). 4 hotels have photos, copied by hand.
- Grants on the table come from Supabase's default privileges (anon, authenticated, service_role: all table rights; the
  policies decide who may do what). The migration itself grants nothing.

## Staging steps (`zlanrsxriiufdhegxbwy`)

1. Confirm the project. Read-only before-check: `supabase/checks/20261018_verify.sql` → all 12 checks false.
   (On 2026-10-21 an earlier 8-check version of this script was run on staging: all false. The current 12-check
   version has not been run on staging yet.)
2. Apply with its history record, in one transaction:
   `psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261018_site_hotels.sql -f supabase/rollout/20261018_record_history.sql`
   (records `20261018102024 site_hotels`, the same version and name as production). This creates the table and seeds
   the 18 hotels, without photos.
3. Read-only after-check: `supabase/checks/20261018_verify.sql` → all 12 true; 18 hotels, 0 with photos.
   The table privileges the app needs are checked one by one, and a missing one is named on its own line:
   `anon` SELECT (the public Hotels page) and `authenticated` SELECT, INSERT (add), UPDATE (save, and the photo
   clean-up fence) and DELETE. (The earlier version checked authenticated's four privileges in a single call, which is
   true if ANY of them is held, so it could pass with SELECT alone; it was replaced on 2026-10-21.) Extra privileges
   that production also has (anon writes, REFERENCES, TRIGGER, TRUNCATE; the rules block anon writes) are not
   required and do not affect the result.
4. **Grants deadline.** Supabase stops giving new tables default grants on existing projects from **30 Oct 2026**.
   Staging still had them on 21 Oct. If step 3 reports any `grant:` line false (applied on or after that date), grant
   only what is missing of the required set (separately approved):
   `grant select on public.site_hotels to anon; grant select, insert, update, delete on public.site_hotels to authenticated;`
   Production also grants these to `service_role` and grants more to both roles; staging does not need that for the tests.
5. Gallery admin read policy on staging (`docs/rollout/2026-10-20-gallery-read-policy.md`) before the photo clean-up
   tests; without it removals on staging only report "not confirmed".
6. Test photos: upload a few uniquely named photos through the staging admin (storage writes).
7. Run the app build against staging, sign in as the staging test admin, and run the Hotels tests (stale save from a
   second tab, a save/delete with the network set to Offline right after pressing, photo replacement and Try again).

## Undoing it on staging only

There is no rollback script. On staging only, it would be: drop the table (and with it the seed rows and any test
rows), drop `public.site_hotels_touch()`, delete history row `20261018102024`. Never on production: the table there
holds the live Hotels page.
