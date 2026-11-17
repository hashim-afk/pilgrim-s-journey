-- APPLY the three October changes to PRODUCTION (fnkuzeheqyewmvuutoaw) – prepared 17 Nov 2026, for the owner to run
-- in the Supabase SQL editor ONLY after approving it. Not run by Claude.
--
-- What it contains, in this order (the same files that were applied and tested on staging):
--   0. Safety guard: stops unless this is production (its history has 20261018102042 enable_http_ext_temp), the
--      changes are not applied yet, and the counts are exactly those of the 17 Nov pre-flight.
--   1. migrations/20261012_invoice_payment_guard.sql
--   2. migrations/20261012_undo_quote_approval.sql
--   3. rollout/20261012_record_history.sql      (records 1 and 2 in the migration history)
--   4. migrations/20261014_agency_payment_atomic.sql
--   5. rollout/20261014_record_history.sql      (records 4)
--   6. Final check: stops unless every new part is in place and every count is unchanged.
--
-- The SQL editor runs the whole text as ONE transaction (no BEGIN/COMMIT inside): if any line fails, including the
-- guard or the final check, NOTHING is applied. Success ends with one row: "APPLIED – all three changes are in place".
-- Payments, invoices, quotes and agencies are not changed. Rollback files: supabase/rollback/20261012_rollback.sql and
-- supabase/rollback/20261014_rollback.sql.

-- 0. Safety guard
do $guard$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261018102042' and name = 'enable_http_ext_temp') then
    raise exception 'STOPPED: this does not look like the production project. Nothing was changed.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version in ('20261012000001', '20261012000002', '20261014000001'))
     or to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)') is not null
     or to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)') is not null then
    raise exception 'STOPPED: the changes are already (partly) in place. Nothing was changed. Send this message to Claude.';
  end if;
  if (select count(*) from public.invoice_payments) <> 27
     or (select count(*) from public.agency_payments) <> 17
     or (select count(*) from public.agency_payment_allocations) <> 16
     or (select coalesce(sum(amount), 0) from public.agency_payments) <> 15220800.00
     or (select max(voucher_number) from public.agency_payments) is distinct from 'KH-PV-2026-0017' then
    raise exception 'STOPPED: the numbers changed since the pre-flight (a payment was added or removed). Nothing was changed. Run the pre-flight again.';
  end if;
end $guard$;


-- ===== 1. supabase/migrations/20261012_invoice_payment_guard.sql (unchanged copy) =====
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

-- ===== 2. supabase/migrations/20261012_undo_quote_approval.sql (unchanged copy) =====
-- Undo a package approval in ONE transaction.
-- Before this, the admin deleted the quote's agency bills itself and then called reset_quote_approval:
-- if the second call failed, the quote stayed "approved" but no longer owed the agency anything.
-- Now both steps happen together or not at all.
-- Money already paid against those bills is kept: deleting a bill removes its allocations
-- (agency_payment_allocations.bill_id is ON DELETE CASCADE), so that money counts as an advance to the agency,
-- exactly as before. reset_quote_approval is unchanged and still does the rest (unlink ticket, optional cancel).

create or replace function public.undo_quote_approval(p_quote_id uuid, p_cancel_invoice boolean)
returns void language plpgsql set search_path = '' as $$
declare q public.package_quotes;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into q from public.package_quotes where id = p_quote_id for update;
  if not found then raise exception 'Quote not found'; end if;
  if q.status <> 'approved' then raise exception 'This quote is not approved.' using errcode = 'check_violation'; end if;
  delete from public.agency_bills where quote_id = q.id;
  perform public.reset_quote_approval(q.id, coalesce(p_cancel_invoice, false));
end; $$;

revoke all on function public.undo_quote_approval(uuid, boolean) from public, anon;
grant execute on function public.undo_quote_approval(uuid, boolean) to authenticated;

-- ===== 3. supabase/rollout/20261012_record_history.sql (unchanged copy) =====
-- Records the two 2026-10-12 migrations in Supabase's migration history.
-- Run it in the SAME transaction as the migrations (see docs/rollout/2026-10-12-admin-audit.md, step 4), so the
-- history can never say "applied" when the change was rolled back, or the other way round.
-- Versions are 14 digits so they can't clash with each other or with the 8-digit file names in supabase/migrations/.
-- Safe to run more than once; does nothing if the history table doesn't exist.
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice 'supabase_migrations.schema_migrations not found: nothing recorded. Note the apply date in the rollout doc instead.';
    return;
  end if;
  insert into supabase_migrations.schema_migrations (version, name)
  values ('20261012000001', 'invoice_payment_guard'), ('20261012000002', 'undo_quote_approval')
  on conflict (version) do nothing;
end $$;

-- ===== 4. supabase/migrations/20261014_agency_payment_atomic.sql (unchanged copy) =====
-- Agency payments in one transaction (follow-up to PR #1, owner decisions of 2026-10-13).
--
-- Before: the admin saved an agency payment and then, in a second request, which bills it pays. If the second request
-- failed, the payment stayed behind with nothing allocated, a voucher email could already be on its way, and a retry
-- created a second payment.
--
-- After:
--  * record_agency_payment(): the payment, its voucher number and all its bill allocations are saved together or not at
--    all. Any part not allocated to a bill is an explicit, unallocated ADVANCE (explicit_allocation = true): it is never
--    applied to the oldest bills automatically.
--  * allocate_agency_advance(): allocates (part of) such an advance to bills later, also in one transaction.
--  * Both are retry-safe: a request id that already saved something returns that result again, but only when every
--    detail matches; otherwise the call is refused. Nothing is ever recorded twice.
--  * Concurrency: payments for one agency take the agency row lock; allocations of one advance take the payment row
--    lock; bills are always locked in id order (no deadlocks). Each statement then sees the other's committed rows.
--  * Every check runs BEFORE the payment row is inserted, so a refused payment does not use up a voucher number.
--
-- Existing rows are not changed: explicit_allocation is false for every payment saved before this migration, and those
-- payments keep today's behaviour (their unallocated part still counts against the oldest bills on screen).
-- Payments made from a ticket (save_ticket_agency_payment) are unchanged.
-- Safe to run more than once.

alter table public.agency_payments add column if not exists request_id uuid;
alter table public.agency_payments add column if not exists explicit_allocation boolean not null default false;
create unique index if not exists agency_payments_request_id_key on public.agency_payments (request_id);
alter table public.agency_payment_allocations add column if not exists request_id uuid;
create unique index if not exists agency_payment_allocations_request_bill_key
  on public.agency_payment_allocations (request_id, bill_id);

-- Checks the allocation lines of one request against the agency's bills and returns their total.
-- Locks each bill (id order). Raises a plain-language error for anything that isn't allowed.
create or replace function public.agency_allocation_lines_check(p_agency_id uuid, p_payment_id uuid, p_lines jsonb)
returns numeric language plpgsql set search_path = '' as $$
declare
  l record;
  b public.agency_bills;
  v_prev uuid;
  v_used numeric;
  v_sum numeric := 0;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'The list of bills is not valid.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e
             where jsonb_typeof(e) <> 'object' or (e ->> 'bill_id') is null or (e ->> 'amount') is null
                or (e ->> 'bill_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                or (e ->> 'amount') !~ '^[0-9]+(\.[0-9]{1,2})?$') then
    raise exception 'Each bill needs an amount in rupees (up to 2 decimals).' using errcode = 'check_violation';
  end if;
  for l in select (e ->> 'bill_id')::uuid as bill_id, (e ->> 'amount')::numeric as amount
           from jsonb_array_elements(p_lines) e order by 1 loop
    if l.amount <= 0 then
      raise exception 'Each amount for a bill must be more than zero.' using errcode = 'check_violation';
    end if;
    if l.bill_id = v_prev then
      raise exception 'The same bill is listed twice.' using errcode = 'check_violation';
    end if;
    v_prev := l.bill_id;
    select * into b from public.agency_bills where id = l.bill_id for update;
    if not found or b.agency_id is distinct from p_agency_id then
      raise exception 'One of the bills does not belong to this agency.' using errcode = 'check_violation';
    end if;
    if p_payment_id is not null and exists (select 1 from public.agency_payment_allocations
                                            where payment_id = p_payment_id and bill_id = l.bill_id) then
      raise exception 'Part of this payment already pays "%". Choose a different bill.', b.description
        using errcode = 'check_violation';
    end if;
    select coalesce(sum(amount), 0) into v_used from public.agency_payment_allocations where bill_id = l.bill_id;
    if v_used + l.amount > b.amount + 0.005 then
      raise exception 'That is more than is left to pay on "%" (% left).', b.description, public.fmt_rs(greatest(b.amount - v_used, 0))
        using errcode = 'check_violation';
    end if;
    v_sum := v_sum + l.amount;
  end loop;
  return v_sum;
end; $$;
-- Helper for the two functions below, which run with the caller's (admin's) rights; never callable by visitors.
revoke all on function public.agency_allocation_lines_check(uuid, uuid, jsonb) from public, anon;
grant execute on function public.agency_allocation_lines_check(uuid, uuid, jsonb) to authenticated;

-- The allocation lines of one request, in a fixed order, for comparing a retry with what was saved.
create or replace function public.agency_allocation_lines_norm(p_lines jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('bill_id', (e ->> 'bill_id')::uuid, 'amount', round((e ->> 'amount')::numeric, 2))
                            order by (e ->> 'bill_id')::uuid), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
$$;
-- Helper for the two functions below, which run with the caller's (admin's) rights; never callable by visitors.
revoke all on function public.agency_allocation_lines_norm(jsonb) from public, anon;
grant execute on function public.agency_allocation_lines_norm(jsonb) to authenticated;

create or replace function public.record_agency_payment(
  p_agency_id uuid, p_paid_on date, p_amount numeric, p_method text, p_reference text, p_paid_from text,
  p_description text, p_allocations jsonb, p_request_id uuid
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  a public.agencies;
  p public.agency_payments;
  v_amount numeric;
  v_lines jsonb := coalesce(p_allocations, '[]'::jsonb);
  v_sum numeric;
  v_inv uuid;
  v_saved jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_request_id is null then raise exception 'Missing request id.' using errcode = 'check_violation'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount more than zero.' using errcode = 'check_violation';
  end if;
  v_amount := round(p_amount, 2);

  -- One payment per agency at a time: whoever waits sees the other's committed payment and allocations.
  select * into a from public.agencies where id = p_agency_id for update;
  if not found then raise exception 'Agency not found.' using errcode = 'check_violation'; end if;

  -- Retry of the same submission: return what was saved, but only if every detail matches.
  select * into p from public.agency_payments where request_id = p_request_id;
  if found then
    select public.agency_allocation_lines_norm(coalesce(jsonb_agg(jsonb_build_object('bill_id', x.bill_id, 'amount', x.amount)), '[]'::jsonb))
      into v_saved from public.agency_payment_allocations x where x.payment_id = p.id and x.request_id = p_request_id;
    if p.agency_id is distinct from p_agency_id
       or p.amount is distinct from v_amount
       or p.paid_on is distinct from coalesce(p_paid_on, current_date)
       or p.method is distinct from coalesce(p_method, 'bank')
       or p.reference is distinct from coalesce(p_reference, '')
       or p.paid_from is distinct from coalesce(p_paid_from, '')
       or p.description is distinct from left(coalesce(p_description, ''), 1000)
       or v_saved is distinct from public.agency_allocation_lines_norm(v_lines) then
      raise exception 'This payment request was already used for a different payment.' using errcode = 'check_violation';
    end if;
    return jsonb_build_object('id', p.id, 'voucher_number', p.voucher_number, 'repeat', true,
                              'allocated', coalesce((select sum(amount) from public.agency_payment_allocations where payment_id = p.id), 0));
  end if;

  -- Every check before anything is inserted (a refused payment uses no voucher number).
  v_sum := public.agency_allocation_lines_check(p_agency_id, null, v_lines);
  if v_sum > v_amount + 0.005 then
    raise exception 'The amounts for the bills add up to more than the payment.' using errcode = 'check_violation';
  end if;

  -- The booking: only when every allocated bill belongs to the same invoice.
  select case when count(*) > 0 and count(b.invoice_id) = count(*) and count(distinct b.invoice_id) = 1
              then (array_agg(b.invoice_id))[1] end
    into v_inv
    from public.agency_bills b
   where b.id in (select (e ->> 'bill_id')::uuid from jsonb_array_elements(v_lines) e);

  insert into public.agency_payments (agency, agency_id, agency_contact, agency_phone, agency_email, agency_address,
      invoice_id, paid_on, amount, method, reference, paid_from, description, request_id, explicit_allocation)
    values (a.name, a.id, left(coalesce(a.contact, ''), 200), left(coalesce(a.phone, ''), 40), left(coalesce(a.email, ''), 200),
      left(coalesce(a.address, ''), 500), v_inv, coalesce(p_paid_on, current_date), v_amount, coalesce(p_method, 'bank'),
      coalesce(p_reference, ''), coalesce(p_paid_from, ''), left(coalesce(p_description, ''), 1000), p_request_id, true)
    returning * into p;

  insert into public.agency_payment_allocations (payment_id, bill_id, amount, request_id)
    select p.id, (e ->> 'bill_id')::uuid, round((e ->> 'amount')::numeric, 2), p_request_id
    from jsonb_array_elements(v_lines) e;

  return jsonb_build_object('id', p.id, 'voucher_number', p.voucher_number, 'repeat', false, 'allocated', v_sum);
end; $$;

revoke all on function public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid) from public, anon;
grant execute on function public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid) to authenticated;

create or replace function public.allocate_agency_advance(p_payment_id uuid, p_allocations jsonb, p_request_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  p public.agency_payments;
  v_lines jsonb := coalesce(p_allocations, '[]'::jsonb);
  v_done jsonb;
  v_used numeric;
  v_sum numeric;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_request_id is null then raise exception 'Missing request id.' using errcode = 'check_violation'; end if;

  -- One allocation of this payment at a time.
  select * into p from public.agency_payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found.' using errcode = 'check_violation'; end if;

  -- Retry of the same submission.
  if exists (select 1 from public.agency_payment_allocations where request_id = p_request_id) then
    select public.agency_allocation_lines_norm(coalesce(jsonb_agg(jsonb_build_object('bill_id', x.bill_id, 'amount', x.amount)), '[]'::jsonb))
      into v_done from public.agency_payment_allocations x where x.request_id = p_request_id;
    if exists (select 1 from public.agency_payment_allocations where request_id = p_request_id and payment_id <> p_payment_id)
       or v_done is distinct from public.agency_allocation_lines_norm(v_lines) then
      raise exception 'This payment request was already used for a different payment.' using errcode = 'check_violation';
    end if;
    select coalesce(sum(amount), 0) into v_used from public.agency_payment_allocations where payment_id = p.id;
    return jsonb_build_object('payment_id', p.id, 'repeat', true, 'advance_left', greatest(p.amount - v_used, 0));
  end if;

  if not p.explicit_allocation or p.legacy then
    raise exception 'Older payments can''t be allocated here: their unallocated part already counts against the oldest bills.'
      using errcode = 'check_violation';
  end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'Choose at least one bill.' using errcode = 'check_violation';
  end if;

  v_sum := public.agency_allocation_lines_check(p.agency_id, p.id, v_lines);
  select coalesce(sum(amount), 0) into v_used from public.agency_payment_allocations where payment_id = p.id;
  if v_used + v_sum > p.amount + 0.005 then
    raise exception 'That is more than the advance left on this payment (%).', public.fmt_rs(greatest(p.amount - v_used, 0))
      using errcode = 'check_violation';
  end if;

  insert into public.agency_payment_allocations (payment_id, bill_id, amount, request_id)
    select p.id, (e ->> 'bill_id')::uuid, round((e ->> 'amount')::numeric, 2), p_request_id
    from jsonb_array_elements(v_lines) e;

  return jsonb_build_object('payment_id', p.id, 'repeat', false, 'advance_left', greatest(p.amount - v_used - v_sum, 0));
end; $$;

revoke all on function public.allocate_agency_advance(uuid, jsonb, uuid) from public, anon;
grant execute on function public.allocate_agency_advance(uuid, jsonb, uuid) to authenticated;

-- ===== 5. supabase/rollout/20261014_record_history.sql (unchanged copy) =====
-- Records migrations/20261014_agency_payment_atomic.sql in Supabase's migration history.
-- Run it in the SAME transaction as the migration. Safe to run more than once; does nothing without the history table.
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice 'supabase_migrations.schema_migrations not found: nothing recorded.';
    return;
  end if;
  insert into supabase_migrations.schema_migrations (version, name)
  values ('20261014000001', 'agency_payment_atomic')
  on conflict (version) do nothing;
end $$;

-- 6. Final check (inside the same transaction: if it fails, everything above is undone)
do $final$
begin
  if not (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments' and column_name = 'request_id')
          and exists (select 1 from pg_trigger where tgname = 'invoices_guard_payments' and tgrelid = 'public.invoices'::regclass)
          and pg_get_functiondef('public.invoice_payments_before_write'::regproc) like '%cannot exceed the remaining balance%'
          and to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)') is not null
          and to_regprocedure('public.undo_quote_approval(uuid, boolean)') is not null
          and to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)') is not null
          and to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)') is not null
          and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'explicit_allocation')
          and not has_function_privilege('anon', 'public.record_invoice_payment(uuid, numeric, date, text, text, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.allocate_agency_advance(uuid, jsonb, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.undo_quote_approval(uuid, boolean)', 'execute')
          and (select count(*) from supabase_migrations.schema_migrations where version in ('20261012000001', '20261012000002', '20261014000001')) = 3) then
    raise exception 'STOPPED at the final check: something is missing. Everything was undone; nothing was changed.';
  end if;
  if (select count(*) from public.invoice_payments) <> 27
     or (select count(*) from public.agency_payments) <> 17
     or (select count(*) from public.agency_payment_allocations) <> 16
     or (select coalesce(sum(amount), 0) from public.agency_payments) <> 15220800.00
     or (select max(voucher_number) from public.agency_payments) is distinct from 'KH-PV-2026-0017'
     or exists (select 1 from public.agency_payments where explicit_allocation) then
    raise exception 'STOPPED at the final check: the existing records do not match. Everything was undone; nothing was changed.';
  end if;
end $final$;

select 'APPLIED – all three changes are in place' as result;
