-- Invoice payments: the same server-side protection ticket payments already have.
--  * A payment can't take an invoice past its total (checked with the invoice row locked,
--    so two payments saved at the same moment can't both slip through).
--  * No new payments on a cancelled invoice (restore it first).
--  * A payment can't be moved to another invoice by an update.
--  * An invoice's total can't be edited below what the customer has already paid.
--  * record_invoice_payment(): one atomic, retry-safe way to record a payment. Each payment form submission
--    carries a request id; sending the same request again (double click, retry after a timeout) returns the
--    payment already saved instead of saving a second one. A request id is only honoured as a retry when every
--    detail matches (invoice, amount, date, method, reference); otherwise the call is refused.
-- Existing rows are not touched (the new request_id column is empty for them). Edits that don't raise an amount
-- (e.g. fixing a reference) keep working even on old data.
-- Receipt numbers are still set here exactly as before (KH-RC-YYYY-0001, never changes).
-- Safe to run more than once: every statement is "create or replace", "if not exists" or "drop ... if exists".
--
-- Concurrency: every write that can change what an invoice is owed takes the invoice row lock first
-- (payments via SELECT ... FOR UPDATE, invoice edits by updating the row). Under READ COMMITTED each statement
-- in a plpgsql function takes a fresh snapshot, so whoever waits for the lock then sees the other's committed
-- payment. Tested in supabase/tests (two and ten payments at once, a payment racing an invoice edit, retries).

alter table public.invoice_payments add column if not exists request_id uuid;
-- Unique per submission. NULLs (all existing rows, and payments saved the old way) don't clash.
create unique index if not exists invoice_payments_request_id_key on public.invoice_payments (request_id);

create or replace function public.invoice_payments_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  inv public.invoices;
  v_other numeric;
begin
  if tg_op = 'INSERT' then
    new.receipt_number := 'KH-RC-' || to_char(coalesce(new.paid_on, current_date), 'YYYY') || '-' ||
                          lpad(nextval('public.receipt_number_seq')::text, 4, '0');
    new.created_at := now();
  else
    new.receipt_number := old.receipt_number;
    new.created_at := old.created_at;
    new.invoice_id := old.invoice_id;
    new.request_id := old.request_id;
  end if;

  if new.amount is null or new.amount <= 0 then
    raise exception 'Enter an amount more than zero.' using errcode = 'check_violation';
  end if;

  -- Lock the invoice so concurrent payments on it are checked one after another.
  select * into inv from public.invoices where id = new.invoice_id for update;
  if not found then raise exception 'Invoice not found.'; end if;

  if tg_op = 'INSERT' or new.amount > old.amount then
    if inv.cancelled then
      raise exception 'This invoice is cancelled. Restore it before recording a payment.' using errcode = 'check_violation';
    end if;
    select coalesce(sum(amount), 0) into v_other
      from public.invoice_payments where invoice_id = new.invoice_id and id <> new.id;
    if v_other + new.amount > inv.total + 0.005 then
      raise exception 'Payment cannot exceed the remaining balance of %.', public.fmt_rs(greatest(inv.total - v_other, 0))
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end; $$;

-- The trigger itself already exists (invoice_payments_before_write); recreate it so this file also works on a fresh database.
drop trigger if exists invoice_payments_before_write on public.invoice_payments;
create trigger invoice_payments_before_write before insert or update on public.invoice_payments
  for each row execute function public.invoice_payments_before_write();

-- Runs after invoices_before_write (triggers fire in name order), so new.total is already worked out.
create or replace function public.invoices_guard_payments() returns trigger
language plpgsql set search_path = '' as $$
declare v_paid numeric;
begin
  if new.total < old.total then
    select coalesce(sum(amount), 0) into v_paid from public.invoice_payments where invoice_id = new.id;
    if new.total + 0.005 < v_paid then
      raise exception 'The new invoice total (%) is less than the % the customer has already paid. Edit or delete payments first.',
        public.fmt_rs(new.total), public.fmt_rs(v_paid) using errcode = 'check_violation';
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists invoices_guard_payments on public.invoices;
create trigger invoices_guard_payments before update on public.invoices
  for each row execute function public.invoices_guard_payments();

-- One call records a payment: lock the invoice, return the existing payment if this request was already saved,
-- otherwise insert (the trigger above checks cancelled / balance). Any failure rolls the whole call back.
create or replace function public.record_invoice_payment(
  p_invoice_id uuid, p_amount numeric, p_paid_on date, p_method text, p_reference text, p_request_id uuid
) returns public.invoice_payments
language plpgsql set search_path = '' as $$
declare r public.invoice_payments;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_request_id is null then raise exception 'Missing request id.' using errcode = 'check_violation'; end if;
  perform 1 from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  select * into r from public.invoice_payments where request_id = p_request_id;
  if found then
    -- Only an exact repeat of the same submission is treated as a retry. If ANY detail differs (invoice, amount,
    -- date, method or reference) this is a different payment that happens to carry an old request id: refuse it,
    -- so a genuine new instalment is never mistaken for a retry and silently "recorded" without being saved.
    if r.invoice_id is distinct from p_invoice_id
       or r.amount is distinct from round(p_amount, 2)
       or r.paid_on is distinct from coalesce(p_paid_on, current_date)
       or r.method is distinct from coalesce(p_method, 'cash')
       or r.reference is distinct from coalesce(p_reference, '') then
      raise exception 'This payment request was already used for a different payment.' using errcode = 'check_violation';
    end if;
    return r; -- the same submission again: same payment, same receipt number
  end if;
  insert into public.invoice_payments (invoice_id, paid_on, amount, method, reference, request_id)
    values (p_invoice_id, coalesce(p_paid_on, current_date), p_amount, coalesce(p_method, 'cash'), coalesce(p_reference, ''), p_request_id)
    returning * into r;
  return r;
end; $$;

revoke all on function public.record_invoice_payment(uuid, numeric, date, text, text, uuid) from public, anon;
grant execute on function public.record_invoice_payment(uuid, numeric, date, text, text, uuid) to authenticated;
