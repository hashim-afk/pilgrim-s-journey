-- Invoice payments: the same server-side protection ticket payments already have.
--  * A payment can't take an invoice past its total (checked with the invoice row locked,
--    so two payments saved at the same moment can't both slip through).
--  * No new payments on a cancelled invoice (restore it first).
--  * A payment can't be moved to another invoice by an update.
--  * An invoice's total can't be edited below what the customer has already paid.
-- Existing rows are not touched. Edits that don't raise an amount (e.g. fixing a reference)
-- keep working even on old data.
-- Receipt numbers are still set here exactly as before (KH-RC-YYYY-0001, never changes).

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
