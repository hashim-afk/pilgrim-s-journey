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

`psql "$DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/rollback/20261014_rollback.sql`

- **What it does:** removes the four functions and the history row.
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
