-- READ-ONLY launch safety check (prepared 17 Nov 2026 for the admin redesign release).
-- It reads table settings, rules (policies), triggers and function permissions. It reads NO customer data and
-- writes nothing: it runs in a read-only transaction that is rolled back. Expected: every "ok" = true.
-- Staging (zlanrsxriiufdhegxbwy) gave all true on 17 Nov. Run on production only with the owner's approval.
begin transaction read only;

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
union all select 'is_admin(): visitors (anon) may not call it',
       coalesce(not has_function_privilege('anon', 'public.is_admin()', 'execute'), false)
union all select 'customer payment guard: balance check + receipt numbers (trigger)',
       exists (select 1 from pg_trigger where tgname = 'invoice_payments_before_write' and tgrelid = 'public.invoice_payments'::regclass and not tgisinternal)
union all select 'invoice total cannot drop below what is paid (trigger)',
       exists (select 1 from pg_trigger where tgname = 'invoices_guard_payments' and tgrelid = 'public.invoices'::regclass and not tgisinternal)
union all select 'agency payment checks + voucher numbers (trigger)',
       exists (select 1 from pg_trigger where tgname = 'agency_payments_before_write' and tgrelid = 'public.agency_payments'::regclass and not tgisinternal)
union all select 'agency allocation checks (trigger)',
       exists (select 1 from pg_trigger where tgname = 'agency_allocations_before_write' and tgrelid = 'public.agency_payment_allocations'::regclass and not tgisinternal)
union all select 'ticket payment limits (trigger)',
       exists (select 1 from pg_trigger where tgname = 'ticket_payments_before_write' and tgrelid = 'public.ticket_payments'::regclass and not tgisinternal)
union all select 'ticket prices cannot drop below what is paid (trigger)',
       exists (select 1 from pg_trigger where tgname = 'tickets_guard_payments' and tgrelid = 'public.tickets'::regclass and not tgisinternal)
union all select 'ticket keeps its agency amount owed in step (trigger)',
       exists (select 1 from pg_trigger where tgname = 'tickets_sync_bill' and tgrelid = 'public.tickets'::regclass and not tgisinternal)
union all select 'quote numbers (trigger)',
       exists (select 1 from pg_trigger where tgname = 'package_quotes_before_write' and tgrelid = 'public.package_quotes'::regclass and not tgisinternal)
union all select 'money functions: visitors (anon) may call none of them',
       coalesce(not (has_function_privilege('anon', to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)')::oid, 'execute')
                  or has_function_privilege('anon', to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)')::oid, 'execute')
                  or has_function_privilege('anon', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)')::oid, 'execute')
                  or has_function_privilege('anon', to_regprocedure('public.undo_quote_approval(uuid, boolean)')::oid, 'execute')), false)
union all select 'website history is admin-read only',
       not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_content_history' and 'anon' = any(roles));

-- Not pass/fail: counts only (no names or amounts), to compare before and after the release. They must not change
-- because of the release itself.
select (select count(*) from public.invoices) as invoices, (select count(*) from public.invoice_payments) as customer_payments,
       (select count(*) from public.agency_payments) as agency_payments, (select count(*) from public.tickets) as tickets,
       (select count(*) from public.package_quotes) as quotes;

rollback;
