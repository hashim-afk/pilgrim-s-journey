-- Applied to Supabase project fnkuzeheqyewmvuutoaw on 2026-10-06 (migration "invoices_and_agency_payments").
-- Kept here for reference. Tables: invoices, invoice_payments, agency_payments (admin-only via is_admin()).
-- Invoice number (KH-YYYY-0001) and total are set by the invoices_before_write trigger.

create sequence if not exists public.invoice_number_seq;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  enquiry_id uuid references public.enquiries(id) on delete set null,
  customer_name text not null check (length(trim(customer_name)) between 1 and 200),
  customer_phone text not null default '' check (length(customer_phone) <= 40),
  issue_date date not null default current_date,
  due_date date,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total numeric(12,2) not null default 0,
  notes text not null default '' check (length(notes) <= 2000),
  cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by_email text
);

create table public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  paid_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','bank','jazzcash','easypaisa','cheque','other')),
  reference text not null default '' check (length(reference) <= 200),
  created_at timestamptz not null default now()
);
create index invoice_payments_invoice_idx on public.invoice_payments(invoice_id);

create table public.agency_payments (
  id uuid primary key default gen_random_uuid(),
  agency text not null check (length(trim(agency)) between 1 and 200),
  invoice_id uuid references public.invoices(id) on delete set null,
  paid_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'bank' check (method in ('cash','bank','jazzcash','easypaisa','cheque','other')),
  reference text not null default '' check (length(reference) <= 200),
  description text not null default '' check (length(description) <= 1000),
  created_at timestamptz not null default now()
);
create index agency_payments_invoice_idx on public.agency_payments(invoice_id);

create or replace function public.invoices_before_write()
returns trigger language plpgsql set search_path = '' as $$
declare item jsonb; subtotal numeric := 0;
begin
  if tg_op = 'INSERT' then
    new.number := 'KH-' || to_char(coalesce(new.issue_date, current_date), 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 4, '0');
    new.created_by_email := auth.jwt() ->> 'email';
    new.created_at := now();
  else
    new.number := old.number; new.created_at := old.created_at; new.created_by_email := old.created_by_email;
  end if;
  for item in select * from jsonb_array_elements(new.items) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'qty') <> 'number' or jsonb_typeof(item -> 'unit_price') <> 'number'
       or (item ->> 'qty')::numeric < 0 or (item ->> 'unit_price')::numeric < 0 then
      raise exception 'Invalid invoice item';
    end if;
    subtotal := subtotal + (item ->> 'qty')::numeric * (item ->> 'unit_price')::numeric;
  end loop;
  new.total := greatest(0, round(subtotal - new.discount, 2));
  new.updated_at := now();
  return new;
end; $$;

create trigger invoices_before_write before insert or update on public.invoices
for each row execute function public.invoices_before_write();

alter table public.invoices enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.agency_payments enable row level security;
create policy "admins manage invoices" on public.invoices for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage invoice payments" on public.invoice_payments for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins manage agency payments" on public.agency_payments for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.invoices, public.invoice_payments, public.agency_payments from anon;
revoke all on sequence public.invoice_number_seq from anon;
grant usage on sequence public.invoice_number_seq to authenticated;

-- 2026-10-06 (migrations "agency_payment_vouchers", "backfill_voucher_numbers"):
create sequence if not exists public.voucher_number_seq;
alter table public.agency_payments
  add column voucher_number text unique not null,
  add column agency_contact text not null default '' check (length(agency_contact) <= 200),
  add column agency_phone text not null default '' check (length(agency_phone) <= 40),
  add column agency_email text not null default '' check (length(agency_email) <= 200),
  add column agency_address text not null default '' check (length(agency_address) <= 500),
  add column paid_from text not null default '' check (length(paid_from) <= 200),
  add column issued_by_email text,
  add column emailed_at timestamptz,
  add column emailed_to text;
-- Trigger agency_payments_before_write sets voucher_number = 'KH-PV-YYYY-0001' on insert and keeps it fixed.

-- 2026-10-06 (migration "receipts_reminders_groups_attachments"):
-- invoice_payments.receipt_number ('KH-RC-YYYY-0001', set by trigger invoice_payments_before_write, never changes)
-- invoices.customer_email, invoices.group_name, invoices.last_reminded_at
-- attachments table (exactly one of invoice_id / invoice_payment_id / agency_payment_id; cascades on delete), admin-only RLS
-- private storage bucket 'proofs' (10 MB, jpeg/png/webp/pdf) with admin-only policies on storage.objects

-- 2026-10-07 (migration "hotels_quotes_tickets"):
-- hotels (city makkah|madinah, rate_basis room|person, rates jsonb per room type in SAR)
-- package_quotes (quote_number 'KH-Q-YYYY-0001' by trigger, inputs jsonb, per_person_pkr, total_pkr)
-- tickets (total_sell = tickets * sell_price and total_buy = tickets * buy_price as generated columns)
-- all admin-only via is_admin()

-- 2026-10-07 (migrations "agencies_and_bills_tables", "agencies_ticket_sync_and_backfill",
--             "approve_quote_function", "reset_quote_approval_function"):
-- agencies (name unique case-insensitive, kind package|ticketing, contact/phone/email/address/notes)
-- agency_bills = what we owe: source ticket|package|manual; ticket_id unique (cascade), quote_id (cascade), invoice_id (set null)
-- agency_payments.agency_id, agency_payments.legacy (true for payments recorded before bills existed; not counted in balances)
-- agency_payment_allocations (payment_id, bill_id, amount) - which bills a payment paid
-- tickets.agency_id, tickets.invoice_id; trigger tickets_sync_bill keeps one bill per ticket = total_buy owed to the ticket's agency
-- package_quotes.status draft|approved, approved_at, agency_id, invoice_id, ticket_mode none|agency|ticket, ticket_id, approved_riyal
-- approve_quote(...) rpc: creates invoice (optional) + package bills + links ticket, atomically; admin-only
-- reset_quote_approval(quote, cancel_invoice) rpc: after the app removes the quote's bills, resets quote, unlinks ticket, optionally cancels invoice
-- all new tables admin-only via is_admin()
