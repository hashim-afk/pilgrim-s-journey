-- READ-ONLY pre-flight checks before applying the 2026-10-12 migrations.
-- Every statement only reads. Run it in the Supabase SQL editor (or psql) on the database you are about to change.
-- Expected results are written next to each query. Stop and investigate anything unexpected.

-- 1. Invoices already paid beyond their total. Expected: 0 rows.
--    (The new rules don't change old rows, but such an invoice would refuse any further payment-amount increase.)
select i.id, i.number, i.total, sum(p.amount) as paid
from public.invoices i join public.invoice_payments p on p.invoice_id = i.id
group by i.id having sum(p.amount) > i.total + 0.005;

-- 2. Cancelled invoices that have payments. Informational: these stay as they are; new payments on them are refused.
select i.id, i.number, count(p.*) as payments
from public.invoices i join public.invoice_payments p on p.invoice_id = i.id
where i.cancelled group by i.id;

-- 3. Objects the migrations replace or depend on. Expected: every row present = true.
select 'invoice_payments_before_write trigger' as object, exists(select 1 from pg_trigger where tgname = 'invoice_payments_before_write') as present
union all select 'invoices_before_write trigger', exists(select 1 from pg_trigger where tgname = 'invoices_before_write')
union all select 'receipt_number_seq', exists(select 1 from pg_class where relname = 'receipt_number_seq' and relkind = 'S')
union all select 'is_admin()', exists(select 1 from pg_proc where proname = 'is_admin')
union all select 'fmt_rs()', exists(select 1 from pg_proc where proname = 'fmt_rs')
union all select 'reset_quote_approval()', exists(select 1 from pg_proc where proname = 'reset_quote_approval')
union all select 'agency_payment_allocations.bill_id ON DELETE CASCADE',
  exists(select 1 from pg_constraint where conname = 'agency_payment_allocations_bill_id_fkey' and confdeltype = 'c');

-- 4. Already applied? Expected before the first run: all false. (Running again is safe – see the rollout doc.)
select 'request_id column' as object, exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments' and column_name = 'request_id') as present
union all select 'record_invoice_payment()', exists(select 1 from pg_proc where proname = 'record_invoice_payment')
union all select 'invoices_guard_payments trigger', exists(select 1 from pg_trigger where tgname = 'invoices_guard_payments')
union all select 'undo_quote_approval()', exists(select 1 from pg_proc where proname = 'undo_quote_approval');

-- 5. The current definition of the function the first migration replaces – save this output with your backup.
select pg_get_functiondef('public.invoice_payments_before_write'::regproc);

-- 6. Approved quotes (an undo on any of these will now go through undo_quote_approval). Informational.
select count(*) as approved_quotes from public.package_quotes where status = 'approved';
