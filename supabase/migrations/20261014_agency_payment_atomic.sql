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
