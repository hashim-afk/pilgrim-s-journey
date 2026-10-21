# Gallery read policy for admins (2026-10-20) — PREPARED, NOT APPLIED

Status: files prepared and tested on a throwaway local Postgres only. Nothing has been applied to staging or production.
Every step below needs its own explicit approval.

## Why

The public `gallery` storage bucket (Gallery pictures, package posters, hotel photos and the Hotels page photo) has
admin upload, update and delete policies but **no read (SELECT) policy**, on staging and production alike (read-only
inspection, 2026-10-19/20). Supabase Storage removes a file by deleting its `storage.objects` row as the signed-in
admin; a row the admin cannot see is never matched, so the removal answers "OK" and removes nothing. On staging a
simulated admin could see 0 of 2 gallery files (Test 0, 2026-10-20, read-only and rolled back).

## Files

| File | Purpose |
|---|---|
| `supabase/migrations/20261020_gallery_admin_read.sql` | Adds policy "Admins can read gallery photos": SELECT, `authenticated`, `bucket_id = 'gallery' and public.is_admin()`. Idempotent. |
| `supabase/rollout/20261020_record_history.sql` | Records version `20261020000001 gallery_admin_read` in the migration history (same transaction). |
| `supabase/checks/20261020_preflight.sql` | Read-only. Stops if the bucket, RLS, `is_admin()`, the three existing gallery policies or the right to create policies (table owner, or Supabase's `supautils.policy_grants` listing `storage.objects` for the role; checked 2026-10-21: `postgres` is listed on staging and production) is missing, or if another policy already lets anyone read gallery files. Counts files (count only). |
| `supabase/checks/20261020_verify.sql` | Read-only. 6 checks, all false before and all true after; lists the gallery policies and the file count. |
| `supabase/rollback/20261020_rollback.sql` | Own BEGIN/COMMIT. Removes only that policy and its history row; refuses if the policy was changed by hand or already removed; checks that every other storage policy and the file counts are unchanged before COMMIT. |
| `supabase/tests/storage_bootstrap.sql`, `supabase/tests/gallery_admin_read.test.sh` | Local test copy of the storage tables with the live policies, and the tests (run by `scripts/test-db.sh`). |

## Release order (hard requirement)

The Hotels code on `main` (and so on production) removes photo files **before** deleting the hotel record, and if the
record delete then fails it also clears the hotel's photo list. Today the missing read policy accidentally stops those
file removals. With this policy they become real. Therefore:

1. The Hotels deletion fix (I16, `e52b52f`) and the Gallery/poster reporting fix (`2b11bb6`) must be live on an
   environment **before or together with** this policy there. Never apply the policy to production first.
2. Recommended before production: protect Hotels saves against overwriting a newer save by another admin (see the
   review of 2026-10-20). With working deletes, a stale save can otherwise point at a photo another admin already removed.

## Steps (each needs separate approval)

Staging (`zlanrsxriiufdhegxbwy`):
1. Confirm the project. Run the pre-flight (read-only). Note B2 (gallery file count).
2. Apply in one transaction:
   `psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261020_gallery_admin_read.sql -f supabase/rollout/20261020_record_history.sql`
3. Run the verify script: 6 × true; file count equal to B2.
4. Repeat Test 0 (read-only, rolled back): the simulated admin should now see every gallery file.
5. Test 1 (separately approved): one uniquely named disposable file under `_delete-test/`, uploaded and removed by an
   admin session; storage's reply must name it, its public URL must answer 400/404, and an exact-name lookup must find
   nothing. Cleanup if anything is left: Supabase dashboard → Storage → `gallery` → `_delete-test/`.
6. Exercise the admin on staging with the new app build: delete a Gallery picture (kept on purpose while older versions
   use it: no warning), delete a poster, delete a hotel and replace a hotel photo; no "not confirmed" warnings expected.

Production (`fnkuzeheqyewmvuutoaw`), only after staging passed and the app with I16 is released there:
7. Same pre-flight, apply, verify; then step 6 on production with care (real content).

Rollback (either project): `psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/rollback/20261020_rollback.sql`
(no `--single-transaction`; the file has its own). Removals go back to removing nothing, and the app reports
"deletion not confirmed" again.

## What changes

- Gallery and poster deletes: files no restorable version uses are actually removed; files still used by the live list or
  the last 30 saved versions are kept on purpose, as before. The "not confirmed" warning should then appear only on a
  real problem.
- Hotel photo clean-up (I16): removals after a confirmed hotel delete, after replacing photos and after a failed save
  actually happen; the "Photo files still to remove" list should normally stay empty.
- Visitors: no change. Public URLs never depended on this policy; anonymous users still cannot list the bucket.
- Future orphan scanner: becomes possible (admins can list the bucket), but is still not safe on its own: new hotel
  photos are uploaded before the hotel row exists, and files may belong to an edit in progress. It needs its own design
  and approval.
