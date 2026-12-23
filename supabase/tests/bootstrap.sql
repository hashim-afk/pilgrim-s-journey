-- Minimal copy of the live schema needed to test the 2026-10-12 migrations on a throwaway local Postgres.
-- Columns and functions mirror the live Supabase project (read 2026-10-12); unrelated tables/columns are left out.
-- Never run this against the real database.
create extension if not exists pgcrypto;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema if not exists auth;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create table public.admin_emails (email text primary key);
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.admin_emails a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
create or replace function public.fmt_rs(x numeric) returns text language sql immutable set search_path = public as $$
  select 'PKR ' || case when x = trunc(x) then to_char(x, 'FM999,999,999,990') else to_char(x, 'FM999,999,999,990.00') end;
$$;
create sequence public.invoice_number_seq;
create sequence public.receipt_number_seq;

create table public.enquiries (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), name text not null, phone text not null,
  package text, travellers integer, preferred_month text, message text, language text, status text not null default 'new', admin_note text
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(), number text not null, customer_name text not null, customer_phone text not null default '',
  issue_date date not null default current_date, due_date date, items jsonb not null default '[]', discount numeric not null default 0,
  total numeric not null default 0, notes text not null default '', cancelled boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), created_by_email text
);
create or replace function public.invoices_before_write() returns trigger language plpgsql set search_path to '' as $$
declare item jsonb; subtotal numeric := 0;
begin
  if tg_op = 'INSERT' then
    new.number := 'KH-' || to_char(coalesce(new.issue_date, current_date), 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 4, '0');
    new.created_by_email := auth.jwt() ->> 'email'; new.created_at := now();
  else
    new.number := old.number; new.created_at := old.created_at; new.created_by_email := old.created_by_email;
  end if;
  for item in select * from jsonb_array_elements(new.items) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'qty') <> 'number' or jsonb_typeof(item -> 'unit_price') <> 'number'
       or (item ->> 'qty')::numeric < 0 or (item ->> 'unit_price')::numeric < 0 then raise exception 'Invalid invoice item'; end if;
    subtotal := subtotal + (item ->> 'qty')::numeric * (item ->> 'unit_price')::numeric;
  end loop;
  new.total := greatest(0, round(subtotal - new.discount, 2)); new.updated_at := now();
  return new;
end; $$;
create trigger invoices_before_write before insert or update on public.invoices for each row execute function public.invoices_before_write();

create table public.invoice_payments (
  id uuid primary key default gen_random_uuid(), invoice_id uuid not null references public.invoices(id) on delete cascade,
  paid_on date not null default current_date, amount numeric(12,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','bank','jazzcash','easypaisa','cheque','other')),
  reference text not null default '', created_at timestamptz not null default now(), receipt_number text not null default ''
);
-- The live receipt-number trigger before 2026-10-12 (no balance check). The migration under test replaces it.
create or replace function public.invoice_payments_before_write() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'INSERT' then
    new.receipt_number := 'KH-RC-' || to_char(coalesce(new.paid_on, current_date), 'YYYY') || '-' || lpad(nextval('public.receipt_number_seq')::text, 4, '0');
    new.created_at := now();
  else new.receipt_number := old.receipt_number; new.created_at := old.created_at; end if;
  return new;
end; $$;
create trigger invoice_payments_before_write before insert or update on public.invoice_payments for each row execute function public.invoice_payments_before_write();

create table public.agencies (
  id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) between 1 and 200),
  kind text not null default 'package' check (kind in ('package','ticketing')), contact text not null default '' check (length(contact) <= 200),
  phone text not null default '' check (length(phone) <= 40), email text not null default '' check (length(email) <= 200),
  address text not null default '' check (length(address) <= 500), notes text not null default '' check (length(notes) <= 1000),
  created_at timestamptz not null default now()
);
create table public.tickets (id uuid primary key default gen_random_uuid(), customer_name text not null, invoice_id uuid references public.invoices(id) on delete set null);
create table public.package_quotes (
  id uuid primary key default gen_random_uuid(), quote_number text not null, travellers integer not null default 1,
  status text not null default 'draft', approved_at timestamptz, agency_id uuid references public.agencies(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null, ticket_mode text not null default 'none',
  ticket_id uuid references public.tickets(id) on delete set null, approved_riyal numeric
);
create table public.agency_bills (
  id uuid primary key default gen_random_uuid(), agency_id uuid not null references public.agencies(id) on delete restrict, source text not null,
  ticket_id uuid references public.tickets(id) on delete cascade, quote_id uuid references public.package_quotes(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null, bill_date date not null default current_date,
  description text not null default '' check (length(description) <= 500), amount numeric(12,2) not null check (amount >= 0),
  created_at timestamptz not null default now()
);
-- Agency payments, allocations and their triggers: copied from the live schema (read 2026-10-12).
create sequence public.voucher_number_seq;
create table public.agency_payments (
  id uuid primary key default gen_random_uuid(), agency text not null check (length(trim(agency)) between 1 and 200),
  invoice_id uuid references public.invoices(id) on delete set null, paid_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'bank' check (method in ('cash','bank','jazzcash','easypaisa','cheque','other')),
  reference text not null default '' check (length(reference) <= 200), description text not null default '' check (length(description) <= 1000),
  created_at timestamptz not null default now(), voucher_number text not null unique,
  agency_contact text not null default '' check (length(agency_contact) <= 200), agency_phone text not null default '' check (length(agency_phone) <= 40),
  agency_email text not null default '' check (length(agency_email) <= 200), agency_address text not null default '' check (length(agency_address) <= 500),
  paid_from text not null default '' check (length(paid_from) <= 200), issued_by_email text, emailed_at timestamptz, emailed_to text,
  agency_id uuid references public.agencies(id) on delete restrict, legacy boolean not null default false,
  ticket_id uuid references public.tickets(id) on delete cascade
);
create table public.agency_payment_allocations (
  id uuid primary key default gen_random_uuid(), payment_id uuid not null references public.agency_payments(id) on delete cascade,
  bill_id uuid not null references public.agency_bills(id) on delete cascade, amount numeric(12,2) not null check (amount > 0),
  unique (payment_id, bill_id)
);
create or replace function public.agency_payments_before_write() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'INSERT' then
    new.voucher_number := 'KH-PV-' || to_char(coalesce(new.paid_on, current_date), 'YYYY') || '-' ||
                          lpad(nextval('public.voucher_number_seq')::text, 4, '0');
    new.issued_by_email := auth.jwt() ->> 'email';
    new.created_at := now();
  else
    new.voucher_number := old.voucher_number;
    new.issued_by_email := old.issued_by_email;
    new.created_at := old.created_at;
  end if;
  return new;
end; $$;
create trigger agency_payments_before_write before insert or update on public.agency_payments for each row execute function public.agency_payments_before_write();
create or replace function public.agency_allocations_before_write() returns trigger language plpgsql set search_path to 'public' as $$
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
create trigger agency_allocations_before_write before insert or update on public.agency_payment_allocations for each row execute function public.agency_allocations_before_write();
create or replace function public.reset_quote_approval(p_quote_id uuid, p_cancel_invoice boolean) returns void language plpgsql set search_path to '' as $$
declare q public.package_quotes;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into q from public.package_quotes where id = p_quote_id for update;
  if not found then raise exception 'Quote not found'; end if;
  if exists (select 1 from public.agency_bills where quote_id = q.id) then raise exception 'Remove the amounts owed for this quote first'; end if;
  if q.ticket_id is not null and q.invoice_id is not null then
    update public.tickets set invoice_id = null where id = q.ticket_id and invoice_id = q.invoice_id;
  end if;
  if p_cancel_invoice and q.invoice_id is not null then update public.invoices set cancelled = true where id = q.invoice_id; end if;
  update public.package_quotes set status = 'draft', approved_at = null, agency_id = null, invoice_id = null,
    ticket_mode = 'none', ticket_id = null, approved_riyal = null where id = q.id;
end; $$;

-- Supabase's defaults: the API roles get table/sequence/function privileges and row-level security decides access.
-- (The pre-flight script checks that these privileges and RLS are in place.)
alter table public.invoices enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.package_quotes enable row level security;
alter table public.agency_bills enable row level security;
alter table public.agencies enable row level security;
alter table public.agency_payments enable row level security;
alter table public.agency_payment_allocations enable row level security;
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- Helper for the tests: run a statement and return the error text ('' when it succeeds).
create or replace function public.t_err(sql text) returns text language plpgsql as $$
begin execute sql; return ''; exception when others then return sqlerrm; end; $$;
create or replace function public.t_assert(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok - %', what; end; $$;
