-- SUPABASE SQL EDITOR EDITION: READ-ONLY pre-flight before applying the three October changes to production
-- (20261012 invoice_payment_guard, 20261012 undo_quote_approval, 20261014 agency_payment_atomic).
-- ONE SELECT statement and nothing else, so it cannot change anything. Same checks as 20261012_preflight.sql and
-- 20261014_preflight.sql (part A), written as rows. Expected: every row with a true/false "ok" is true.
-- Rows with an empty "ok" are information: send them as they are. The last row is the current text of the one
-- existing function the first change replaces (a program, not customer data), to compare with the rollback file.
select chk.check, chk.ok, null::text as value from (
-- Roles
select 'roles anon and authenticated exist' as check,
       (select count(*) = 2 from pg_roles where rolname in ('anon', 'authenticated')) as ok
-- Tables and columns used by the changes
union all select 'customer side: every table and column the changes use exists',
       (select bool_and(exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = v.t and column_name = v.c))
        from (values ('invoices','id'),('invoices','total'),('invoices','cancelled'),
                     ('invoice_payments','id'),('invoice_payments','invoice_id'),('invoice_payments','paid_on'),('invoice_payments','amount'),
                     ('invoice_payments','method'),('invoice_payments','reference'),('invoice_payments','receipt_number'),('invoice_payments','created_at'),
                     ('package_quotes','id'),('package_quotes','status'),('package_quotes','approved_at'),('package_quotes','agency_id'),
                     ('package_quotes','invoice_id'),('package_quotes','ticket_mode'),('package_quotes','ticket_id'),('package_quotes','approved_riyal'),
                     ('agency_bills','id'),('agency_bills','quote_id'),('agency_payment_allocations','id'),('agency_payment_allocations','bill_id'),
                     ('tickets','id'),('tickets','invoice_id')) as v(t, c))
union all select 'agency side: every table and column the changes use exists',
       (select bool_and(exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = v.t and column_name = v.c))
        from (values ('agencies','id'),('agencies','name'),('agencies','contact'),('agencies','phone'),('agencies','email'),('agencies','address'),
                     ('agency_bills','agency_id'),('agency_bills','invoice_id'),('agency_bills','description'),('agency_bills','amount'),
                     ('agency_payments','id'),('agency_payments','agency'),('agency_payments','agency_id'),('agency_payments','invoice_id'),
                     ('agency_payments','paid_on'),('agency_payments','amount'),('agency_payments','method'),('agency_payments','reference'),
                     ('agency_payments','paid_from'),('agency_payments','description'),('agency_payments','voucher_number'),
                     ('agency_payments','agency_contact'),('agency_payments','agency_phone'),('agency_payments','agency_email'),
                     ('agency_payments','agency_address'),('agency_payments','legacy'),
                     ('agency_payment_allocations','payment_id'),('agency_payment_allocations','amount')) as v(t, c))
union all select 'payment amounts are numbers (numeric)',
       not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments' and column_name = 'amount' and data_type <> 'numeric')
union all select 'columns the changes add are absent or already the right type',
       not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and ((table_name in ('invoice_payments', 'agency_payments', 'agency_payment_allocations') and column_name = 'request_id' and data_type <> 'uuid')
                     or (table_name = 'agency_payments' and column_name = 'explicit_allocation' and data_type <> 'boolean')))
-- Numbering
union all select 'receipt and voucher numbering sequences exist, and the admin role may use them',
       coalesce((select relkind = 'S' from pg_class where oid = to_regclass('public.receipt_number_seq'))
            and (select relkind = 'S' from pg_class where oid = to_regclass('public.voucher_number_seq'))
            and has_sequence_privilege('authenticated', 'public.receipt_number_seq', 'usage')
            and has_sequence_privilege('authenticated', 'public.voucher_number_seq', 'usage'), false)
-- Existing functions and triggers the changes build on
union all select 'existing functions the changes build on are all there',
       (select bool_and(to_regprocedure(f) is not null)
        from unnest(array['public.is_admin()', 'public.fmt_rs(numeric)', 'public.reset_quote_approval(uuid, boolean)',
                          'public.invoice_payments_before_write()', 'public.invoices_before_write()',
                          'public.agency_payments_before_write()', 'public.agency_allocations_before_write()']) f)
union all select 'existing triggers the changes build on are all there',
       (select bool_and(exists (select 1 from pg_trigger where tgname = v.tg and tgrelid = to_regclass(v.t) and not tgisinternal))
        from (values ('invoices_before_write', 'public.invoices'), ('invoice_payments_before_write', 'public.invoice_payments'),
                     ('agency_payments_before_write', 'public.agency_payments'),
                     ('agency_allocations_before_write', 'public.agency_payment_allocations')) as v(tg, t))
union all select 'deleting an agency bill removes its allocations (needed by undo approval)',
       exists (select 1 from pg_constraint where conrelid = to_regclass('public.agency_payment_allocations') and contype = 'f'
               and confrelid = to_regclass('public.agency_bills') and confdeltype = 'c')
union all select 'one allocation per payment and bill (unique)',
       exists (select 1 from pg_constraint where conrelid = to_regclass('public.agency_payment_allocations') and contype = 'u'
               and pg_get_constraintdef(oid) = 'UNIQUE (payment_id, bill_id)')
-- Permissions the admin role needs (the new functions run with the admin's own rights)
union all select 'the admin role has every table permission the changes need',
       (select bool_and(has_table_privilege('authenticated', v.t, v.p))
        from (values ('public.invoices','select'),('public.invoices','update'),('public.invoice_payments','select'),('public.invoice_payments','insert'),
                     ('public.package_quotes','select'),('public.package_quotes','update'),('public.agency_bills','select'),('public.agency_bills','update'),
                     ('public.agency_bills','delete'),('public.tickets','update'),('public.agencies','select'),('public.agencies','update'),
                     ('public.agency_payments','select'),('public.agency_payments','insert'),
                     ('public.agency_payment_allocations','select'),('public.agency_payment_allocations','insert')) as v(t, p))
union all select 'the admin role may use is_admin, fmt_rs and reset_quote_approval',
       coalesce(has_function_privilege('authenticated', 'public.is_admin()', 'execute')
            and has_function_privilege('authenticated', 'public.fmt_rs(numeric)', 'execute')
            and has_function_privilege('authenticated', 'public.reset_quote_approval(uuid, boolean)', 'execute'), false)
union all select 'row-level security is on for all eight money tables',
       (select bool_and(coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false))
        from unnest(array['invoices','invoice_payments','package_quotes','agency_bills','agencies','agency_payments','agency_payment_allocations','tickets']) t)
-- Data
union all select 'no invoice is already paid beyond its total',
       not exists (select 1 from public.invoices i join public.invoice_payments p on p.invoice_id = i.id
                   group by i.id, i.total having sum(p.amount) > i.total + 0.005)
union all select 'none of the three changes is in place yet (expected before applying)',
       to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)') is null
       and to_regprocedure('public.undo_quote_approval(uuid, boolean)') is null
       and to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)') is null
       and not exists (select 1 from pg_trigger where tgname = 'invoices_guard_payments')
union all select 'migration history table exists (the changes are recorded there)',
       to_regclass('supabase_migrations.schema_migrations') is not null
) chk
union all
select 'info: cancelled invoices that have payments (stay as they are)', null,
       (select count(distinct i.id) from public.invoices i join public.invoice_payments p on p.invoice_id = i.id where i.cancelled)::text
union all select 'info: approved quotes', null, (select count(*) from public.package_quotes where status = 'approved')::text
union all select 'info: customer payments now', null, (select count(*) from public.invoice_payments)::text
union all select 'info: agency payments now', null, (select count(*) from public.agency_payments)::text
union all select 'info: agency allocations now', null, (select count(*) from public.agency_payment_allocations)::text
union all select 'info: total paid to agencies now', null, (select coalesce(sum(amount), 0) from public.agency_payments)::text
union all select 'info: last voucher number now', null, (select max(voucher_number) from public.agency_payments)::text
union all select 'info: current invoice_payments_before_write (replaced by the first change)', null,
       pg_get_functiondef('public.invoice_payments_before_write()'::regprocedure);
