-- SUPABASE SQL EDITOR EDITION (launch_safety_check). ONE read-only SELECT statement and nothing else, so the editor shows its
-- result (the editor only shows the result of the LAST statement, which in the other version is the closing "rollback").
-- A single SELECT cannot change data, settings or permissions. Expected: every row with a true/false "ok" is true,
-- rows where "ok" is empty are counts to note down - no names and no per-customer amounts.
select chk.check, chk.ok, null::text as value from (
with money(t) as (values ('invoices'), ('invoice_payments'), ('agencies'), ('agency_bills'), ('agency_payments'),
                         ('agency_payment_allocations'), ('package_quotes'), ('tickets'), ('ticket_payments'), ('attachments'), ('hotels'))
select 'every public table has row-level security on' as check,
       not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity) as ok
union all select 'money tables: only admins may read or change them (one is_admin() rule each, nothing for visitors)',
       (select bool_and(
          exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = m.t and p.cmd = 'ALL'
                  and replace(p.qual, 'public.', '') = 'is_admin()')
          and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = m.t
                  and (replace(coalesce(p.qual, ''), 'public.', '') <> 'is_admin()' or 'anon' = any(p.roles))))
        from money m)
union all select 'enquiries: visitors may only send one (no reading)',
       not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'enquiries' and cmd <> 'INSERT' and 'anon' = any(roles))
union all select 'is_admin(): visitors (anon) may not use it',
       coalesce(not has_function_privilege('anon', 'public.is_admin()', 'execute'), false)
union all select 'customer payment guard: balance check + receipt numbers (trigger)',
       exists (select 1 from pg_trigger where tgname = 'invoice_payments_before_write' and tgrelid = 'public.invoice_payments'::regclass and not tgisinternal)
union all select 'invoice total cannot go below what is paid (trigger)',
       exists (select 1 from pg_trigger where tgname = 'invoices_guard_payments' and tgrelid = 'public.invoices'::regclass and not tgisinternal)
union all select 'agency payment checks + voucher numbers (trigger)',
       exists (select 1 from pg_trigger where tgname = 'agency_payments_before_write' and tgrelid = 'public.agency_payments'::regclass and not tgisinternal)
union all select 'agency allocation checks (trigger)',
       exists (select 1 from pg_trigger where tgname = 'agency_allocations_before_write' and tgrelid = 'public.agency_payment_allocations'::regclass and not tgisinternal)
union all select 'ticket payment limits (trigger)',
       exists (select 1 from pg_trigger where tgname = 'ticket_payments_before_write' and tgrelid = 'public.ticket_payments'::regclass and not tgisinternal)
union all select 'ticket prices cannot go below what is paid (trigger)',
       exists (select 1 from pg_trigger where tgname = 'tickets_guard_payments' and tgrelid = 'public.tickets'::regclass and not tgisinternal)
union all select 'ticket keeps its agency amount owed in step (trigger)',
       exists (select 1 from pg_trigger where tgname = 'tickets_sync_bill' and tgrelid = 'public.tickets'::regclass and not tgisinternal)
union all select 'quote numbers (trigger)',
       exists (select 1 from pg_trigger where tgname = 'package_quotes_before_write' and tgrelid = 'public.package_quotes'::regclass and not tgisinternal)
union all select 'money functions: visitors (anon) may use none of them',
       coalesce(not (has_function_privilege('anon', to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)')::oid, 'execute')
                  or has_function_privilege('anon', to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)')::oid, 'execute')
                  or has_function_privilege('anon', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)')::oid, 'execute')
                  or has_function_privilege('anon', to_regprocedure('public.undo_quote_approval(uuid, boolean)')::oid, 'execute')), false)
union all select 'website history is admin-read only',
       not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_content_history' and 'anon' = any(roles))
) chk
union all
select 'count: invoices (note it down)', null, (select count(*) from public.invoices)::text
union all select 'count: customer payments (note it down)', null, (select count(*) from public.invoice_payments)::text
union all select 'count: agency payments (note it down)', null, (select count(*) from public.agency_payments)::text
union all select 'count: tickets (note it down)', null, (select count(*) from public.tickets)::text
union all select 'count: quotes (note it down)', null, (select count(*) from public.package_quotes)::text;
