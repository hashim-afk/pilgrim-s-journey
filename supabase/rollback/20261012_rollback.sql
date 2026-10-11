-- Rollback for the 2026-10-12 migrations. Only if something is wrong after applying them.
-- Payments, invoices and quotes are NOT changed by this file. The app keeps working after a rollback: it falls back
-- to its older way of saving payments and undoing approvals when the new functions are missing.
-- Run inside one transaction:
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/rollback/20261012_rollback.sql

-- 1. One-step undo of an approval.
drop function if exists public.undo_quote_approval(uuid, boolean);

-- 2. Retry-safe payment function and the invoice-total guard.
drop function if exists public.record_invoice_payment(uuid, numeric, date, text, text, uuid);
drop trigger if exists invoices_guard_payments on public.invoices;
drop function if exists public.invoices_guard_payments();

-- 3. Put back the receipt-number trigger exactly as it was before 2026-10-12 (read from the live database on
--    2026-10-12; compare with the output you saved from checks/20261012_preflight.sql query 5).
create or replace function public.invoice_payments_before_write()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if tg_op = 'INSERT' then
    new.receipt_number := 'KH-RC-' || to_char(coalesce(new.paid_on, current_date), 'YYYY') || '-' ||
                          lpad(nextval('public.receipt_number_seq')::text, 4, '0');
    new.created_at := now();
  else
    new.receipt_number := old.receipt_number;
    new.created_at := old.created_at;
  end if;
  return new;
end; $function$;

-- 4. Take the two migrations out of Supabase's migration history (added by rollout/20261012_record_history.sql).
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version in ('20261012000001', '20261012000002');
  end if;
end $$;

-- 5. Optional: the request_id column only holds the ids of payments saved through record_invoice_payment.
--    Leaving it is harmless. To remove it as well (those ids are then lost, the payments are not):
-- drop index if exists public.invoice_payments_request_id_key;
-- alter table public.invoice_payments drop column if exists request_id;
