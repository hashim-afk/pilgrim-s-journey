# Rolling out atomic agency payments (follow-up to PR #1)

Branch `fix/agency-payment-atomic`, built on PR #1 (`47a7869`). Separate PR, with its own staging validation. Nothing in
this document has been run against production.

## What changes

| Part | Where |
|---|---|
| Payment + bill allocations + voucher number in **one** transaction; retry-safe; advances explicit | `supabase/migrations/20261014_agency_payment_atomic.sql` (`record_agency_payment`) |
| Allocating an advance to bills later, in one transaction | same migration (`allocate_agency_advance`) |
| Agencies page: one outcome message, look-up before retry, voucher email only after a confirmed save, unallocated advances shown, *Allocate advance*, warning on bills of cancelled invoices, English and Urdu | `src/components/admin-agencies.tsx`, `src/lib/agency-payment.ts`, `src/lib/agency-ledger.ts`, `src/lib/admin-i18n.ts` |

The migration adds four columns and two indexes, and four functions. It **changes no existing row**: every older payment
keeps `explicit_allocation = false` and is displayed exactly as before (its unallocated part counts against the oldest
bills). Payments made from a ticket are unchanged.

Both directions are compatible:
- **Old app with the migration applied:** it still inserts payments directly. They get `explicit_allocation = false`
  and behave like all older payments.
- **New app without the migration:** it falls back to the older two requests, with one honest outcome message and no
  email after a failure.

## Order

1. PR #1 is rolled out first (its migrations and app).
2. Staging (`zlanrsxriiufdhegxbwy`), fabricated data only:
   - pre-flight `supabase/checks/20261014_preflight.sql`;
   - apply in one transaction;
   - `supabase/checks/20261014_verify.sql`;
   - functional checks;
   - rollback, re-apply, verify.
   The preview for this branch needs Preview-only Vercel variables pointing at staging, as for PR #1.
3. Production, only with approval:
   - back up;
   - run the pre-flight and note B2;
   - apply with
     ```
     psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction \
       -f supabase/migrations/20261014_agency_payment_atomic.sql -f supabase/rollout/20261014_record_history.sql
     ```
   - run verify (every `ok` true; the counts equal B2);
   - merge;
   - smoke-check the Agencies page;
   - watch the next real agency payment.

   Don't record test payments on production: even a rolled-back one can use up a voucher number.

## Rollback

`psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/rollback/20261014_rollback.sql`

The file has its own `BEGIN` and `COMMIT`, so it is run **without** `--single-transaction` (in the SQL editor: the whole
file as one query). It cannot tell which project it is connected to, so confirm the project first.

- **Preconditions (production included):** 20261014 was applied with the documented command, so history row
  `20261014000001 agency_payment_atomic` exists; the four functions exist with their exact signatures; and the role
  running it may drop those functions, delete from the history table and lock the two agency payment tables (the
  `postgres` role of the SQL editor can).
- **Before changing anything it stops if:** the migration-history table is missing; that history row is not there
  exactly once (wrong database, applied some other way, or already rolled back); any of the four functions is missing;
  or schema `public` has more than these four functions with those names.
- **While it runs:** it locks `agency_payments` and `agency_payment_allocations` in `SHARE` mode until `COMMIT`. Reading
  is not affected. Saving an agency payment or allocation waits for the rollback (normally well under a second; about
  1.4 s in the slowed-down local test) and then goes ahead. If a payment is being saved at the moment the rollback
  starts, the rollback waits at most 5 seconds (`lock_timeout`), then stops with a lock-timeout error and nothing has
  changed; run it again.
- **Before `COMMIT` it compares with a snapshot taken after the lock:**
  - every agency payment and allocation row in full (voucher numbers included), their counts, and the voucher sequence;
  - in schema `public` only, by full definition: every other function (body, settings, security, grants), every table,
    view, sequence and index (kind, row-level security, grants), every column (type, not null, default, grants),
    constraint, index, trigger (and whether it is enabled) and row-level security policy (command, roles, expressions).

  It also checks that the four functions and the history row are gone and that the kept columns and indexes are still
  there. Any difference raises one error listing every problem, and the whole transaction rolls back.
- **Not checked:** other schemas (`auth`, `storage`, …), data in tables other than the two above, other sequences,
  ownership, comments, types and extensions. The rollback changes none of them: its only changes are the four `RESTRICT`
  drops and one history row. A schema change made by someone else at the same moment in `public` makes it stop (safe;
  run it again).
- **What it does:** removes the four functions (`RESTRICT`, never `CASCADE`) and the history row.
- **What it keeps:** every payment, voucher number and allocation, plus the new columns and indexes. Payments saved
  while the migration was in place keep `explicit_allocation = true`, so their advances stay unallocated on screen
  rather than suddenly paying the oldest bills.
- **App after a rollback:** it falls back to the older two requests.

This was tested: rollback, then the records compared, then re-apply.

## Known limits

- **Old payments' money vs explicit allocations.** The database limits explicit allocations to the bill amount minus
  explicit allocations; it does not count older payments' oldest-first money. The form only offers bills that still
  show a balance. Worst case: an older payment's spare money moves to the next-oldest bill on screen. Nothing is
  counted twice.
- **Older payments can't be allocated later.** Their behaviour is unchanged.
- **One payment, one bill, one allocation.** A payment can't be allocated to the same bill twice; the database's
  existing unique rule keeps one allocation per payment and bill. The second attempt is refused with a clear message
  rather than overwriting history.
- **Voucher numbers can still skip** when a payment is refused by a check inside the transaction (rare, because the
  checks run before the payment row is inserted) or deleted.
