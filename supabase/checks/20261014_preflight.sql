-- READ-ONLY pre-flight for migrations/20261014_agency_payment_atomic.sql. Runs in a read-only transaction that is rolled back.
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/checks/20261014_preflight.sql
-- Part A stops with "PRE-FLIGHT FAILED: ..." naming every missing dependency. Part B is informational.
begin transaction read only;

do $$
declare
  missing text[] := '{}';
  c record;
  col text;
begin
  for c in select unnest(array['anon', 'authenticated']) as r loop
    if not exists (select 1 from pg_roles where rolname = c.r) then missing := missing || format('role %s', c.r); end if;
  end loop;
  for c in select * from (values
      ('agencies', array['id','name','contact','phone','email','address']),
      ('agency_bills', array['id','agency_id','invoice_id','description','amount']),
      ('agency_payments', array['id','agency','agency_id','invoice_id','paid_on','amount','method','reference','paid_from','description',
                                'voucher_number','agency_contact','agency_phone','agency_email','agency_address','legacy']),
      ('agency_payment_allocations', array['id','payment_id','bill_id','amount'])) as v(t, cols) loop
    if to_regclass(format('public.%I', c.t)) is null then missing := missing || format('table public.%s', c.t); continue; end if;
    foreach col in array c.cols loop
      if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = c.t and column_name = col) then
        missing := missing || format('column public.%s.%s', c.t, col);
      end if;
    end loop;
  end loop;
  -- Columns this migration adds "if not exists": if they already exist they must have the expected type.
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'request_id' and data_type <> 'uuid')
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payment_allocations' and column_name = 'request_id' and data_type <> 'uuid')
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'explicit_allocation' and data_type <> 'boolean') then
    missing := missing || 'an existing request_id / explicit_allocation column has the wrong type'::text;
  end if;
  if to_regclass('public.voucher_number_seq') is null then missing := missing || 'sequence public.voucher_number_seq'::text;
  elsif not has_sequence_privilege('authenticated', 'public.voucher_number_seq', 'usage') then
    missing := missing || 'authenticated: USAGE on public.voucher_number_seq'::text;
  end if;
  for c in select unnest(array['public.is_admin()', 'public.fmt_rs(numeric)', 'public.agency_payments_before_write()',
                               'public.agency_allocations_before_write()']) as f loop
    if to_regprocedure(c.f) is null then missing := missing || format('function %s', c.f); end if;
  end loop;
  for c in select * from (values ('agency_payments_before_write', 'public.agency_payments'),
                                 ('agency_allocations_before_write', 'public.agency_payment_allocations')) as v(tg, t) loop
    if not exists (select 1 from pg_trigger where tgname = c.tg and tgrelid = to_regclass(c.t) and not tgisinternal) then
      missing := missing || format('trigger %s on %s', c.tg, c.t);
    end if;
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = to_regclass('public.agency_payment_allocations') and contype = 'u'
                 and pg_get_constraintdef(oid) = 'UNIQUE (payment_id, bill_id)') then
    missing := missing || 'unique (payment_id, bill_id) on agency_payment_allocations'::text;
  end if;
  for c in select * from (values ('public.agencies', 'select'), ('public.agencies', 'update'),
      ('public.agency_bills', 'select'), ('public.agency_bills', 'update'),
      ('public.agency_payments', 'select'), ('public.agency_payments', 'insert'),
      ('public.agency_payment_allocations', 'select'), ('public.agency_payment_allocations', 'insert')) as v(t, p) loop
    if to_regclass(c.t) is not null and not has_table_privilege('authenticated', c.t, c.p) then
      missing := missing || format('authenticated: %s on %s', upper(c.p), c.t);
    end if;
  end loop;
  for c in select unnest(array['agencies', 'agency_bills', 'agency_payments', 'agency_payment_allocations']) as t loop
    if to_regclass(format('public.%I', c.t)) is not null
       and not (select relrowsecurity from pg_class where oid = to_regclass(format('public.%I', c.t))) then
      missing := missing || format('row-level security on public.%s', c.t);
    end if;
  end loop;
  if cardinality(missing) > 0 then raise exception 'PRE-FLIGHT FAILED: %', array_to_string(missing, '; '); end if;
end $$;

select 'pre-flight part A passed' as result;

-- B1. Already applied? Expected before the first run: all false.
select 'record_agency_payment()' as object, to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)') is not null as present
union all select 'allocate_agency_advance()', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)') is not null
union all select 'agency_payments.explicit_allocation', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'explicit_allocation');

-- B2. Counts to note before applying; the verify script's counts must match them.
select (select count(*) from public.agency_payments) as agency_payments_before,
       (select count(*) from public.agency_payment_allocations) as allocations_before,
       (select coalesce(sum(amount), 0) from public.agency_payments) as paid_total_before,
       (select max(voucher_number) from public.agency_payments) as last_voucher_before;

rollback;
