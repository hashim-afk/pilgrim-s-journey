-- READ-ONLY pre-flight checks before applying the 2026-10-12 migrations.
-- Run on the database you are about to change (staging first), e.g.
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/checks/20261012_preflight.sql
-- or paste it into the Supabase SQL editor. The whole file runs in a READ ONLY transaction that is rolled back,
-- so it cannot change anything.
--
-- Part A stops with an error naming every missing dependency. Do not apply the migrations until it passes.
-- Part B is informational: save its output with your backup.

begin transaction read only;

-- A. Everything the two migrations rely on. Stops with "PRE-FLIGHT FAILED: ..." if anything is missing.
do $$
declare
  missing text[] := '{}';
  c record;
  tbl text;
  col text;
  cols jsonb := jsonb_build_object(
    -- table             columns read or written by the migrations (and by reset_quote_approval, which undo calls)
    'invoices',          jsonb_build_array('id', 'total', 'cancelled'),
    'invoice_payments',  jsonb_build_array('id', 'invoice_id', 'paid_on', 'amount', 'method', 'reference',
                                           'receipt_number', 'created_at'),
    'package_quotes',    jsonb_build_array('id', 'status', 'approved_at', 'agency_id', 'invoice_id', 'ticket_mode',
                                           'ticket_id', 'approved_riyal'),
    'agency_bills',      jsonb_build_array('id', 'quote_id'),
    'agency_payment_allocations', jsonb_build_array('id', 'bill_id'),
    'tickets',           jsonb_build_array('id', 'invoice_id')
  );
begin
  -- Roles the grants refer to.
  for c in select unnest(array['anon', 'authenticated']) as r loop
    if not exists (select 1 from pg_roles where rolname = c.r) then missing := missing || format('role %s', c.r); end if;
  end loop;

  -- Tables and columns.
  for tbl in select jsonb_object_keys(cols) loop
    if to_regclass(format('public.%I', tbl)) is null then
      missing := missing || format('table public.%s', tbl);
      continue;
    end if;
    for col in select jsonb_array_elements_text(cols -> tbl) loop
      if not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = tbl and column_name = col) then
        missing := missing || format('column public.%s.%s', tbl, col);
      end if;
    end loop;
  end loop;

  -- Column types the new code compares against.
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments'
             and column_name = 'amount' and data_type <> 'numeric') then
    missing := missing || 'invoice_payments.amount must be numeric'::text;
  end if;
  -- request_id is added "if not exists": if a column of that name already exists it must already be uuid.
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments'
             and column_name = 'request_id' and data_type <> 'uuid') then
    missing := missing || 'invoice_payments.request_id exists but is not uuid'::text;
  end if;

  -- Receipt numbers: the replaced trigger keeps using this sequence, called with the admin's own role.
  if to_regclass('public.receipt_number_seq') is null
     or (select relkind from pg_class where oid = to_regclass('public.receipt_number_seq')) <> 'S' then
    missing := missing || 'sequence public.receipt_number_seq'::text;
  elsif exists (select 1 from pg_roles where rolname = 'authenticated')
        and not has_sequence_privilege('authenticated', 'public.receipt_number_seq', 'usage') then
    missing := missing || 'authenticated: USAGE on public.receipt_number_seq'::text;
  end if;

  -- Functions, by exact signature.
  for c in select unnest(array['public.is_admin()', 'public.fmt_rs(numeric)',
                               'public.reset_quote_approval(uuid, boolean)',
                               'public.invoice_payments_before_write()', 'public.invoices_before_write()']) as f loop
    if to_regprocedure(c.f) is null then missing := missing || format('function %s', c.f); end if;
  end loop;

  -- Triggers. invoices_before_write must exist: it recalculates invoices.total, and the new invoices_guard_payments
  -- trigger (alphabetically after it, so it runs after it) checks that recalculated total.
  if not exists (select 1 from pg_trigger where tgname = 'invoices_before_write'
                 and tgrelid = to_regclass('public.invoices') and not tgisinternal) then
    missing := missing || 'trigger invoices_before_write on public.invoices'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'invoice_payments_before_write'
                 and tgrelid = to_regclass('public.invoice_payments') and not tgisinternal) then
    missing := missing || 'trigger invoice_payments_before_write on public.invoice_payments'::text;
  end if;

  -- Undo relies on deleting a bill removing its payment allocations.
  if not exists (select 1 from pg_constraint
                 where conrelid = to_regclass('public.agency_payment_allocations') and contype = 'f'
                   and confrelid = to_regclass('public.agency_bills') and confdeltype = 'c') then
    missing := missing || 'agency_payment_allocations.bill_id -> agency_bills ON DELETE CASCADE'::text;
  end if;

  -- The new functions run with the caller's rights (not security definer): the admin role needs these privileges,
  -- and row-level security must stay on.
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    for c in select * from (values
        ('public.invoices', 'select'), ('public.invoices', 'update'),
        ('public.invoice_payments', 'select'), ('public.invoice_payments', 'insert'),
        ('public.package_quotes', 'select'), ('public.package_quotes', 'update'),
        ('public.agency_bills', 'select'), ('public.agency_bills', 'delete'),
        ('public.tickets', 'update')) as v(t, p) loop
      if to_regclass(c.t) is not null and not has_table_privilege('authenticated', c.t, c.p) then
        missing := missing || format('authenticated: %s on %s', upper(c.p), c.t);
      end if;
    end loop;
    for c in select unnest(array['public.is_admin()', 'public.fmt_rs(numeric)',
                                 'public.reset_quote_approval(uuid, boolean)']) as f loop
      if to_regprocedure(c.f) is not null and not has_function_privilege('authenticated', c.f, 'execute') then
        missing := missing || format('authenticated: EXECUTE on %s', c.f);
      end if;
    end loop;
  end if;
  for c in select unnest(array['invoices', 'invoice_payments', 'package_quotes', 'agency_bills']) as t loop
    if to_regclass(format('public.%I', c.t)) is not null
       and not (select relrowsecurity from pg_class where oid = to_regclass(format('public.%I', c.t))) then
      missing := missing || format('row-level security on public.%s', c.t);
    end if;
  end loop;

  -- Data: an invoice already paid beyond its total would refuse every later payment-amount increase.
  if to_regclass('public.invoices') is not null and to_regclass('public.invoice_payments') is not null
     and exists (select 1 from public.invoices i join public.invoice_payments p on p.invoice_id = i.id
                 group by i.id, i.total having sum(p.amount) > i.total + 0.005) then
    missing := missing || 'no invoice may already be paid beyond its total (see query B1)'::text;
  end if;

  if cardinality(missing) > 0 then
    raise exception 'PRE-FLIGHT FAILED: %', array_to_string(missing, '; ');
  end if;
  raise notice 'PRE-FLIGHT OK: every dependency of the 2026-10-12 migrations is present.';
end $$;

select 'pre-flight part A passed' as result;

-- B1. Invoices already paid beyond their total. Expected: 0 rows (part A already stops otherwise).
select i.id, i.number, i.total, sum(p.amount) as paid
from public.invoices i join public.invoice_payments p on p.invoice_id = i.id
group by i.id having sum(p.amount) > i.total + 0.005;

-- B2. Cancelled invoices that have payments. Informational: they stay as they are; new payments on them are refused.
--     (Cancelling an invoice that already has payments is still allowed – a business decision, unchanged here.)
select i.id, i.number, count(p.*) as payments
from public.invoices i join public.invoice_payments p on p.invoice_id = i.id
where i.cancelled group by i.id;

-- B3. Already applied? Expected before the first run: all false. (Running again is safe – see the rollout doc.)
select 'request_id column' as object, exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments' and column_name = 'request_id') as present
union all select 'record_invoice_payment()', to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)') is not null
union all select 'invoices_guard_payments trigger', exists(select 1 from pg_trigger where tgname = 'invoices_guard_payments')
union all select 'undo_quote_approval()', to_regprocedure('public.undo_quote_approval(uuid, boolean)') is not null;

-- B4. The current definition of the function the first migration replaces – save this output with your backup.
select pg_get_functiondef('public.invoice_payments_before_write'::regproc);

-- B5. Approved quotes (an undo on any of these will now go through undo_quote_approval). Informational.
select count(*) as approved_quotes from public.package_quotes where status = 'approved';

-- B6. Payment count – note it; the verify script's count must match it after applying.
select count(*) as invoice_payments_before from public.invoice_payments;

rollback;
