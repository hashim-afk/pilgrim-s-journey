-- Ticket Information: customer payments per ticket, agency payments per ticket, and server-side limits.
-- Applied to project fnkuzeheqyewmvuutoaw in parts (ticket_payments_table, ticket_payment_limits, ticket_agency_payment_rpc).

-- Money as "Rs. 100,000" for error messages.
create or replace function public.fmt_rs(x numeric) returns text
language sql immutable set search_path = public as $$
  select 'Rs. ' || case when x = trunc(x) then to_char(x, 'FM999,999,999,990') else to_char(x, 'FM999,999,999,990.00') end;
$$;

-- 1. Customer payments (installments) on a ticket.
create table if not exists public.ticket_payments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  paid_on date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','bank','jazzcash','easypaisa','cheque','other')),
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ticket_payments_ticket_idx on public.ticket_payments(ticket_id);
alter table public.ticket_payments enable row level security;
create policy "admins manage ticket payments" on public.ticket_payments for all using (public.is_admin()) with check (public.is_admin());

-- 2. Agency payments made from a ticket belong to that ticket (deleted with it).
alter table public.agency_payments add column if not exists ticket_id uuid references public.tickets(id) on delete cascade;
create index if not exists agency_payments_ticket_idx on public.agency_payments(ticket_id);

-- 3. A customer payment can't take the ticket past its total selling price.
create or replace function public.ticket_payments_before_write() returns trigger
language plpgsql set search_path = public as $$
declare t public.tickets; v_other numeric;
begin
  if tg_op = 'UPDATE' then new.ticket_id := old.ticket_id; new.created_at := old.created_at; else new.created_at := now(); end if;
  new.updated_at := now();
  select * into t from public.tickets where id = new.ticket_id for update;
  if not found then raise exception 'Ticket not found.'; end if;
  if t.invoice_id is not null then
    raise exception 'This ticket is part of a booking invoice. Record the customer''s payment on that invoice instead.' using errcode = 'check_violation';
  end if;
  select coalesce(sum(amount), 0) into v_other from public.ticket_payments where ticket_id = new.ticket_id and id <> new.id;
  if v_other + new.amount > t.total_sell + 0.005 then
    raise exception 'Payment cannot exceed the remaining customer balance of %.', public.fmt_rs(greatest(t.total_sell - v_other, 0)) using errcode = 'check_violation';
  end if;
  return new;
end; $$;
create trigger ticket_payments_before_write before insert or update on public.ticket_payments
  for each row execute function public.ticket_payments_before_write();

-- 4. Money tied to a bill can't exceed the bill, nor the payment it comes from.
create or replace function public.agency_allocations_before_write() returns trigger
language plpgsql set search_path = public as $$
declare v_bill numeric; v_other numeric; v_pay numeric; v_pay_other numeric;
begin
  select amount into v_bill from public.agency_bills where id = new.bill_id for update;
  select coalesce(sum(amount), 0) into v_other from public.agency_payment_allocations where bill_id = new.bill_id and id <> new.id;
  if v_other + new.amount > v_bill + 0.005 then
    raise exception 'Payment cannot exceed the remaining agency balance of %.', public.fmt_rs(greatest(v_bill - v_other, 0)) using errcode = 'check_violation';
  end if;
  select amount into v_pay from public.agency_payments where id = new.payment_id;
  select coalesce(sum(amount), 0) into v_pay_other from public.agency_payment_allocations where payment_id = new.payment_id and id <> new.id;
  if v_pay_other + new.amount > v_pay + 0.005 then
    raise exception 'The amounts given to bills add up to more than the payment.' using errcode = 'check_violation';
  end if;
  return new;
end; $$;
create trigger agency_allocations_before_write before insert or update on public.agency_payment_allocations
  for each row execute function public.agency_allocations_before_write();

-- 5. Editing a ticket can't push its totals below what has already been paid.
create or replace function public.tickets_guard_payments() returns trigger
language plpgsql set search_path = public as $$
declare v_sell numeric := new.tickets::numeric * new.sell_price;
        v_buy numeric := new.tickets::numeric * new.buy_price;
        v_cust numeric; v_ag numeric;
begin
  select coalesce(sum(amount), 0) into v_cust from public.ticket_payments where ticket_id = new.id;
  if v_cust > v_sell + 0.005 then
    raise exception 'The new total selling price (%) is less than the % the customer has already paid. Edit or delete customer payments first.', public.fmt_rs(v_sell), public.fmt_rs(v_cust) using errcode = 'check_violation';
  end if;
  if v_cust > 0 and new.invoice_id is not null and old.invoice_id is null then
    raise exception 'This ticket already has customer payments, so it can''t be added to a booking invoice.' using errcode = 'check_violation';
  end if;
  select coalesce(sum(a.amount), 0) into v_ag from public.agency_payment_allocations a join public.agency_bills b on b.id = a.bill_id where b.ticket_id = new.id;
  if v_ag > 0 and new.agency_id is distinct from old.agency_id then
    raise exception 'This ticket already has payments to its agency. Delete those agency payments before changing the agency.' using errcode = 'check_violation';
  end if;
  if v_ag > v_buy + 0.005 then
    raise exception 'The new total purchasing price (%) is less than the % already paid to the agency. Edit or delete agency payments first.', public.fmt_rs(v_buy), public.fmt_rs(v_ag) using errcode = 'check_violation';
  end if;
  return new;
end; $$;
create trigger tickets_guard_payments before update on public.tickets
  for each row execute function public.tickets_guard_payments();

-- 6. Add or edit an agency payment for one ticket, in one step.
create or replace function public.save_ticket_agency_payment(
  p_ticket_id uuid, p_payment_id uuid, p_paid_on date, p_amount numeric, p_method text, p_note text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare t public.tickets; a public.agencies; v_bill uuid; v_id uuid; v_n int;
begin
  if not public.is_admin() then raise exception 'Not allowed.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount more than zero.' using errcode = 'check_violation'; end if;
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found then raise exception 'Ticket not found.'; end if;
  if t.agency_id is null then raise exception 'Choose the agency for this ticket first.' using errcode = 'check_violation'; end if;
  select id into v_bill from public.agency_bills where ticket_id = p_ticket_id for update;
  if v_bill is null then raise exception 'This ticket has nothing to pay to the agency (purchasing price is zero).' using errcode = 'check_violation'; end if;
  select * into a from public.agencies where id = t.agency_id;

  if p_payment_id is null then
    insert into public.agency_payments (agency, agency_id, ticket_id, paid_on, amount, method, description,
      agency_contact, agency_phone, agency_email, agency_address)
    values (a.name, a.id, p_ticket_id, coalesce(p_paid_on, current_date), p_amount, coalesce(p_method, 'bank'),
      left(coalesce(p_note, ''), 1000), left(coalesce(a.contact, ''), 200), left(coalesce(a.phone, ''), 40),
      left(coalesce(a.email, ''), 200), left(coalesce(a.address, ''), 500))
    returning id into v_id;
    insert into public.agency_payment_allocations (payment_id, bill_id, amount) values (v_id, v_bill, p_amount);
    return v_id;
  end if;

  select count(*) into v_n from public.agency_payment_allocations where payment_id = p_payment_id;
  if not exists (select 1 from public.agency_payments where id = p_payment_id and ticket_id = p_ticket_id) or v_n <> 1 then
    raise exception 'This payment was recorded on the Agencies page. Edit it there.' using errcode = 'check_violation';
  end if;
  update public.agency_payments set paid_on = coalesce(p_paid_on, paid_on), amount = p_amount, method = coalesce(p_method, method),
    description = left(coalesce(p_note, ''), 1000) where id = p_payment_id;
  update public.agency_payment_allocations set amount = p_amount, bill_id = v_bill where payment_id = p_payment_id;
  return p_payment_id;
end; $$;

-- 7. Return tickets and stops (layovers). stops / return_stops are lists of city names in travel order.
alter table public.tickets
  add column if not exists trip_type text not null default 'oneway' check (trip_type in ('oneway','return')),
  add column if not exists stops jsonb not null default '[]'::jsonb check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) <= 5),
  add column if not exists return_date date,
  add column if not exists return_stops jsonb not null default '[]'::jsonb check (jsonb_typeof(return_stops) = 'array' and jsonb_array_length(return_stops) <= 5);
alter table public.tickets add constraint tickets_return_needs_date check (trip_type = 'oneway' or return_date is not null);

-- 8. Money in messages is written "PKR 100,000", like the rest of the admin panel.
create or replace function public.fmt_rs(x numeric) returns text
language sql immutable set search_path = public as $$
  select 'PKR ' || case when x = trunc(x) then to_char(x, 'FM999,999,999,990') else to_char(x, 'FM999,999,999,990.00') end;
$$;

-- 9. The return journey has its own departure and destination airports (it can differ from the outbound, e.g. back from Madinah).
--    stops / return_stops hold the connecting airports in order. Existing return tickets are filled from the outbound route.
alter table public.tickets
  add column if not exists return_from text not null default '' check (length(return_from) <= 80),
  add column if not exists return_to text not null default '' check (length(return_to) <= 80);
update public.tickets set return_from = flight_to, return_to = flight_from
  where trip_type = 'return' and return_from = '' and return_to = '';
-- Up to 10 connecting airports each way.
alter table public.tickets drop constraint if exists tickets_stops_check;
alter table public.tickets drop constraint if exists tickets_return_stops_check;
alter table public.tickets add constraint tickets_stops_check check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) <= 10);
alter table public.tickets add constraint tickets_return_stops_check check (jsonb_typeof(return_stops) = 'array' and jsonb_array_length(return_stops) <= 10);
