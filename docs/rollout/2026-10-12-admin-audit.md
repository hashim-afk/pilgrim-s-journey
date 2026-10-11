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

### How a payment retry is recognised

Each opening of the payment form gets a new request id. Pressing **Record payment** again in the same form (a double
click, or after the answer was lost) sends the same id. The database treats it as a retry **only if every detail
matches** – invoice, amount, date, method and reference – and then returns the payment already saved (same receipt
number). If any detail differs, it refuses with "This payment request was already used for a different payment"; the
admin is told to check the payments list, and pressing again records it as a new payment with a new id. So two real
instalments for the same amount are never merged, and one submission is never saved twice.

When the app can't tell whether a payment was saved (the connection dropped after sending), it no longer says
"Payment not saved". It says it couldn't confirm, and asks the admin to check the payments list before recording again.

## Assumptions

- The live schema matches what was read on 2026-10-12 (see "Objects not in version control" below). The pre-flight
  script checks everything the migrations rely on and stops if anything is missing.
- Admin users reach the database as the `authenticated` role and `is_admin()` decides access – unchanged.
- Payments are only recorded through the admin. No other system writes to `invoice_payments`.
- Two payments for the same invoice are rare; when they happen at the same moment, the second waits for the first
  (row lock on the invoice) for at most a few milliseconds.

## 1. Back up production (before anything)

This backup is **only** for restoring production. It contains customer names, phone numbers and payments, so it is
never used to build staging.

1. Supabase dashboard → Database → Backups: confirm the latest daily backup (or point-in-time recovery) exists.
2. Also take a logical dump of the application schema and data:
   `pg_dump "$PROD_DB_URL" --schema=public --no-owner -Fc -f prod-public-2026-10-12.dump`
   (connection string from Supabase → Project settings → Database). Keep it encrypted, with the owner only, and delete it
   once the rollout has been stable for a few weeks.
3. Things a `public` dump does **not** contain and how they are covered:
   - sign-in accounts (`auth` schema) – covered by the Supabase backup; these migrations don't touch them;
   - storage buckets, their policies and the picture/proof files – covered by the Supabase backup; not touched;
   - edge functions and their secrets – kept in Supabase and `supabase/functions/`; not touched.
4. Run the pre-flight script (step 2) and keep its output (query B4 is the trigger function being replaced; B6 is the
   payment count).

## 2. Pre-flight (read-only)

`supabase/checks/20261012_preflight.sql` runs inside a read-only transaction that is rolled back.

```
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/checks/20261012_preflight.sql
```

(or paste it into the SQL editor). Part A checks every dependency and **stops with `PRE-FLIGHT FAILED: …`** naming
each missing item:
- roles `anon`, `authenticated`;
- tables and the columns used: `invoices` (total, cancelled), `invoice_payments` (incl. `receipt_number`),
  `package_quotes` (status, approved_at, agency_id, invoice_id, ticket_mode, ticket_id, approved_riyal),
  `agency_bills.quote_id`, `agency_payment_allocations.bill_id`, `tickets.invoice_id`;
- `invoice_payments.amount` is numeric; `request_id`, if it already exists, is uuid;
- sequence `receipt_number_seq`, and `authenticated` may use it;
- functions by exact signature: `is_admin()`, `fmt_rs(numeric)`, `reset_quote_approval(uuid, boolean)`,
  `invoice_payments_before_write()`, `invoices_before_write()`;
- triggers `invoices_before_write` and `invoice_payments_before_write`;
- `agency_payment_allocations.bill_id → agency_bills` is ON DELETE CASCADE;
- the table/function privileges the new functions need as `authenticated`, and row-level security switched on;
- no invoice is already paid beyond its total.

Part B is informational: B1 overpaid invoices (0 rows), B2 cancelled invoices with payments, B3 "already applied?"
(all false the first time), B4 the current trigger function, B5 approved quotes, B6 the payment count.

The pre-flight script and its "stops when something is missing" behaviour are tested (`bun run test:db`).

## 3. Staging – without copying customer data

The Vercel preview of the branch is connected to the **production** database (the app's default). Don't record test
payments there. Build a separate staging project instead:

1. **Create** a new Supabase project for staging (Supabase "branches" build from the repository's migrations, which
   are incomplete – see the end of this document – so use a separate project).
2. **Schema only** from production, no rows:
   `pg_dump "$PROD_DB_URL" --schema=public --schema-only --no-owner -f staging-schema.sql`
   This carries tables, functions, triggers, sequences, grants and row-level-security policies of `public` – no
   customer data. Load it: `psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f staging-schema.sql`.
3. **Storage**: in the staging dashboard create the buckets `gallery` (public) and `proofs` (private). Recreate
   their policies – list them on production with this read-only query and run the output on staging:
   ```sql
   select format('create policy %I on storage.objects as %s for %s to %s%s%s;', policyname, permissive, cmd,
     array_to_string(roles, ', '), coalesce(' using (' || qual || ')', ''), coalesce(' with check (' || with_check || ')', ''))
   from pg_policies where schemaname = 'storage' and tablename = 'objects';
   ```
   Don't copy proof files (they are customers' documents). Upload a few test pictures in the staging admin instead.
4. **Sign-in**: don't copy `auth.users`. In staging → Authentication → Users, add a test admin with a test address,
   then `insert into public.admin_emails (email) values ('<test address>');`. Copy the auth settings by hand
   (email provider on, Site URL and redirect URLs = the staging preview's address).
5. **Edge functions**: deploy `supabase/functions/*` to staging. Set their secrets to a test mailbox (or leave the
   email password unset so sending fails safely) – never the live mailbox.
6. **Non-personal content** (optional): the website text and hotel rates contain no customer data:
   `pg_dump "$PROD_DB_URL" --data-only --no-owner -t public.site_content -t public.hotels -f staging-content.sql`.
   Leave out `site_content_history` (it records who saved what). Pictures in that content still point at production
   storage, so they show but staging can't change them.
7. **Test records**: enter invoices, payments, agencies, tickets and quotes through the staging admin with made-up
   names.
8. Run the pre-flight (step 2) on staging; it must pass. Then apply the migrations on staging exactly as in step 4,
   including recording them in the migration history.
9. Point a preview at staging: Vercel → Project → Settings → Environment Variables, for the **Preview** environment of
   this branch only, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the staging project's values;
   redeploy the preview.
10. On that preview, sign in as the test admin and check:
    - a part payment; a payment more than what's owed (refused by the field);
    - pressing Record payment twice quickly (one payment);
    - **two instalments for the same amount**: record one, close the form, record the same amount again with another date
      (two payments, two receipt numbers);
    - in the browser's developer tools, set the network to Offline right after pressing Record payment, then back online:
      the message says it couldn't confirm; the list shows whether it was saved; pressing again doesn't duplicate it;
    - approve a test quote and undo it; delete a gallery picture and load an older version from History;
    - switch the admin to Urdu and repeat one payment.
11. Rehearse the rollback on staging (see "Rollback"), check the app still works, then apply the migrations again.

## 4. Apply to production

Only after step 3 passes and the owner agrees. Do it at a quiet time.

**Apply both files in one transaction**, so either everything is applied or nothing is. With `psql`:

```
psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction \
  -f supabase/migrations/20261012_invoice_payment_guard.sql \
  -f supabase/migrations/20261012_undo_quote_approval.sql \
  -f supabase/rollout/20261012_record_history.sql
```

`--single-transaction` wraps all the files in one `BEGIN … COMMIT`; `ON_ERROR_STOP` makes any error roll the whole
thing back. In the SQL editor instead: paste `begin;`, then the two migration files and the history file, then
`commit;`, and run it as one query; if anything errors, run `rollback;` and nothing has changed.

The migrations briefly lock `invoice_payments` (creating the unique index) and replace a trigger; with this table's size
that takes well under a second.

Then run `supabase/checks/20261012_verify.sql` – every `ok` must be `true` (before the migrations they are false;
none of them is always true), and `invoice_payments_now` must equal the B6 count from step 1. **Do not** test by
recording payments on production (even a rolled-back test uses up a receipt number).

### Migration history

Supabase keeps the list of applied migrations in `supabase_migrations.schema_migrations` (`version`, `name`, …). The
earlier migrations of this project were applied through Supabase's migration tool, which recorded them there with its
own timestamp versions – those don't match the 8-digit file names in `supabase/migrations/`, and two files here share
`20261012`. So:

- **Don't use `supabase db push`** for this rollout: it compares file names with that table and would try to re-run or
  mis-order files.
- Before applying, look at the history (read-only): `select version, name from supabase_migrations.schema_migrations order by version;`
- `supabase/rollout/20261012_record_history.sql` adds one row per migration – versions `20261012000001`
  (`invoice_payment_guard`) and `20261012000002` (`undo_quote_approval`) – in the same transaction as the change, so the
  history can't disagree with the schema. It does nothing if the rows are already there, and skips quietly if the
  history table doesn't exist.
- After a rollback, delete those two rows in the same transaction as the rollback (the rollback file says how).

## 5. Release the app

1. Merge PR #1 into `main` (this also syncs to Lovable) – Vercel deploys production.
2. In the live admin, open one invoice and one quote to confirm the pages load. Record the next real payment as usual.

## Rollback

- **App only:** revert the merge commit on `main` (Vercel redeploys the previous version). The database changes can
  stay – the old app works with them.
- **Database:** `psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/rollback/20261012_rollback.sql`.
  It removes the three new functions and the invoice-total trigger, restores the previous receipt-number trigger and
  removes the two history rows. No payments, invoices or quotes are changed; the `request_id` column and its index stay
  (harmless, empty for old rows). The new app keeps working (it falls back). Tested: rollback, then the migrations apply
  again.
- **Worst case:** restore from the Supabase backup or the dump from step 1 (loses anything recorded after it – only if
  data was damaged, which these migrations don't do).

## Gallery files kept on purpose

Deleting a gallery picture or poster now takes it off the website immediately, but its file is only removed when no
restorable version (the last 30 saved versions of the gallery and of the posters) still shows it. Files that are kept
this way are unused storage, never a broken page. To tidy up much later, list files in the `gallery` bucket that are not
referenced by `site_content` or `site_content_history` and delete those by hand.

## Browser tests never touch Supabase

`bun run test:e2e` starts its own dev server on 127.0.0.1 with `VITE_SUPABASE_URL` set to a host that doesn't exist
(`https://e2e-fake-supabase.invalid`), so even the first, server-side page load can't reach the live project; the
browser's requests are answered by an in-memory fake. The server refuses to start without these settings, an already
running server is never reused, and any request to a real `*.supabase.co` host is blocked and fails the test. Never
point the browser tests at a Vercel preview or the live site – they record payments and delete pictures.

## Known follow-up (not part of this PR): agency payments in one step

Paying an agency (`src/components/admin-agencies.tsx`) still saves in **two requests**: the payment, then which bills
it pays. If the second request fails, the payment exists without its allocations – it shows as an advance to the agency
and the bills still look unpaid (an error is shown, but so is the "saved" message). Nothing is lost or duplicated, and
it can be fixed by hand by deleting and re-entering the payment. This PR doesn't depend on it and doesn't change it.

Proposed fix: a `record_agency_payment(...)` database function that saves the payment and its allocations in one
transaction, with a request id and the same "every detail must match" retry rule as invoice payments, plus a check
that allocations don't exceed each bill. Same rollout pattern: migration + pre-flight + tests + staging.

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
- Functions/triggers: `is_admin()`, `fmt_rs()`, `invoice_payments_before_write()` (its pre-2026-10-12 body is in the
  rollback file), `invoices_before_write()`, `agency_payments_before_write()`, `package_quotes_before_write()`,
  `touch_updated_at()` (+ `hotels_touch`, `site_content_touch`, `tickets_touch`), `record_site_content_history()`
  (+ `site_content_history_after_write`), `tickets_sync_bill()`, `approve_quote()`, `reset_quote_approval()`.
- Sequences: `receipt_number_seq`, invoice- and quote-number sequences.
- Row-level-security policies on all the tables above; storage buckets `gallery` (public) and `proofs` (private) and
  their policies.
- Edge-function secrets (the email password) – set in Supabase, never in the repository.

This is why staging is built from a schema-only dump (step 3) and why the pre-flight checks every dependency.
Recommended (separate task): capture the live schema as a baseline migration (`supabase db pull`, reviewed), and
rename the repository's migration files to unique 14-digit versions that match the recorded history, so a new
environment can be built from the repository alone.
