# Rolling out the 2026-10-12 admin fixes (PR #1)

This is how to take pull request #1 from "tested on a copy" to "live", one reversible step at a time.
Nothing in this document has been run against the production database yet.

## What changes

| Part | Where | Needs the database change? |
|---|---|---|
| Admin app fixes (load errors, safe website saving, payment checks by the field, gallery delete/restore, …) | `src/**` | No. The app checks for the new database functions and falls back to the old way when they are missing. |
| Invoice payment guard + retry-safe `record_invoice_payment()` + invoice-total guard | `supabase/migrations/20261012_invoice_payment_guard.sql` | – |
| One-step `undo_quote_approval()` | `supabase/migrations/20261012_undo_quote_approval.sql` | – |

The two migrations only **add** things (one nullable column, one unique index, three functions, one trigger) and
**replace** one trigger function (`invoice_payments_before_write`, which keeps setting receipt numbers exactly as before).
No existing row is updated or deleted. Both files are safe to run more than once (tested).

Both directions are compatible:
- the app that is live today keeps working after the migrations are applied (its payment inserts go through the
  same trigger, now with the balance check; its two-step undo still works because `reset_quote_approval` is unchanged);
- the new app keeps working before the migrations are applied (it falls back).

## Assumptions

- The live schema matches what was read on 2026-10-12 (see "Objects not in version control" below). The pre-flight
  script checks the parts the migrations rely on.
- Admin users reach the database as the `authenticated` role and `is_admin()` decides access – unchanged.
- Payments are only recorded through the admin. No other system writes to `invoice_payments`.
- Two payments for the same invoice are rare; when they happen at the same moment, the second waits for the first
  (row lock on the invoice) for at most a few milliseconds.

## 1. Before anything – back up

1. Supabase dashboard → Database → Backups: confirm a recent backup exists, or (better) take a fresh logical dump:
   `pg_dump --schema=public --no-owner "$PROD_DB_URL" > backup-2026-10-12.sql`
   (connection string from Supabase → Project settings → Database; keep the file somewhere safe).
2. Note the number of payments: `select count(*) from public.invoice_payments;`

## 2. Pre-flight (read-only) on production

Run `supabase/checks/20261012_preflight.sql` in the SQL editor. Expected:
- query 1 (invoices already paid beyond their total): **0 rows** (on 2026-10-12: 0 of 17 invoices);
- query 3: every object **present = true**;
- query 4: every object **present = false** (not applied yet);
- query 5: save the output next to the backup (it is the function the migration replaces).

If query 1 returns rows, stop: decide with the owner what those invoices should say before enforcing the rule.

## 3. Staging

The Vercel preview of the branch is connected to the **production** database (the app's default). Don't record test
payments there. Instead:

1. Create a staging database: a new free Supabase project (or a Supabase branch), restore the dump from step 1 into it.
2. Apply both migrations to staging (SQL editor, `20261012_invoice_payment_guard.sql` first, then
   `20261012_undo_quote_approval.sql`).
3. Run `supabase/checks/20261012_verify.sql` on staging – every `ok` must be `true`.
4. Point a preview at staging: Vercel → Project → Settings → Environment Variables, for the **Preview** environment of
   this branch only, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the staging project's values;
   redeploy the preview. (`src/lib/supabase.ts` reads these.)
5. On that preview, sign in and try: a part payment; a payment more than what's owed (must be refused by the field);
   pressing Record payment twice quickly (one payment); approve a test quote and undo it; delete a gallery picture and
   load an older version from History; switch the admin to Urdu and repeat one payment.

## 4. Apply to production

Only after step 3 passes and the owner agrees.

1. SQL editor → run `supabase/migrations/20261012_invoice_payment_guard.sql`.
2. Run `supabase/migrations/20261012_undo_quote_approval.sql`.
3. Run `supabase/checks/20261012_verify.sql` – every `ok` must be `true`, and the payment count must equal the note
   from step 1. **Do not** test by recording payments on production (even a rolled-back test uses up a receipt number).

## 5. Release the app

1. Merge PR #1 into `main` (this also syncs to Lovable) – Vercel deploys production.
2. In the live admin, open one invoice and one quote to confirm the pages load. Record the next real payment as usual.

## Rollback

- **App only:** revert the merge commit on `main` (Vercel redeploys the previous version). The database changes can
  stay – the old app works with them.
- **Database:** run `supabase/rollback/20261012_rollback.sql` inside one transaction. It removes the three new
  functions and the invoice-total trigger, and restores the previous receipt-number trigger. No payments, invoices or
  quotes are changed. The new app keeps working (it falls back). Tested: rollback, then the migrations apply again.
- **Worst case:** restore the dump from step 1 (loses anything recorded after it – only if data was damaged, which
  these migrations don't do).

## Gallery files kept on purpose

Deleting a gallery picture or poster now takes it off the website immediately, but its file is only removed when no
restorable version (the last 30 saved versions of the gallery and of the posters) still shows it. Files that are kept
this way are unused storage, never a broken page. To tidy up much later, list files in the `gallery` bucket that are not
referenced by `site_content` or `site_content_history` and delete those by hand.

## Objects not in version control

The repository's migrations only cover what was added from 2026-10-06. These objects exist in the live database
(read on 2026-10-12) but are **not** created by any file in `supabase/migrations/`:

- Tables: `admin_emails`, `site_content`, `site_content_history`, `enquiries`, `hotels`, `package_quotes`, `tickets`
  (base table – later migrations only add columns), `agencies`, `agency_bills`, `agency_payment_allocations`, `attachments`.
- Columns only described in comments in `20261006_*.sql`, not created by it: `invoices.customer_email`,
  `invoices.group_name`, `invoices.last_reminded_at`, `invoice_payments.receipt_number`, `agency_payments.agency_id`,
  `agency_payments.legacy`, the package-quote approval columns.
- `20261006_*.sql` also references `public.enquiries` and `public.is_admin()`, which no file creates, so that file
  can't be run on an empty database on its own.
- Functions/triggers: `is_admin()`, `invoice_payments_before_write()` (its pre-2026-10-12 body is in the rollback file),
  `agency_payments_before_write()`, `package_quotes_before_write()`, `touch_updated_at()` (+ `hotels_touch`,
  `site_content_touch`, `tickets_touch`), `record_site_content_history()` (+ `site_content_history_after_write`),
  `tickets_sync_bill()`, `approve_quote()`, `reset_quote_approval()`.
- Sequences: `receipt_number_seq`, quote-number sequence.
- Row-level-security policies on all the tables above; storage buckets `gallery` (public) and `proofs` (private) and
  their policies.
- Edge-function secrets (the email password) – set in Supabase, never in the repository.

Recommended (separate task): `supabase db pull` against production to capture these as a baseline migration, so a new
environment can be built from the repository alone.
