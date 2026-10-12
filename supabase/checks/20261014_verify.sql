-- READ-ONLY checks after applying migrations/20261014_agency_payment_atomic.sql. Expected: every "ok" = true
-- (all false before the migration; none is always true). Runs in a read-only transaction that is rolled back.
-- Do NOT record test payments on production: even a rolled-back payment can use up a voucher number.
begin transaction read only;

select 'agency_payments.request_id (uuid) + unique index' as check,
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'request_id' and data_type = 'uuid')
       and exists (select 1 from pg_index x join pg_class c on c.oid = x.indexrelid where c.relname = 'agency_payments_request_id_key' and x.indisunique) as ok
union all select 'agency_payments.explicit_allocation (boolean, default false)',
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'explicit_allocation'
               and data_type = 'boolean' and column_default = 'false' and is_nullable = 'NO')
union all select 'allocations.request_id + unique (request_id, bill_id)',
       exists (select 1 from pg_index x join pg_class c on c.oid = x.indexrelid where c.relname = 'agency_payment_allocations_request_bill_key' and x.indisunique)
union all select 'record_agency_payment exists', to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)') is not null
union all select 'record_agency_payment refuses a reused request id with other details',
       coalesce(pg_get_functiondef(to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)')) like '%already used for a different payment%', false)
union all select 'allocate_agency_advance exists', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)') is not null
union all select 'admin role may call both',
       coalesce(has_function_privilege('authenticated', to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)')::oid, 'execute')
            and has_function_privilege('authenticated', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)')::oid, 'execute'), false)
union all select 'visitors (anon) may call none',
       coalesce(not has_function_privilege('anon', to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)')::oid, 'execute')
            and not has_function_privilege('anon', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)')::oid, 'execute')
            and not has_function_privilege('anon', to_regprocedure('public.agency_allocation_lines_check(uuid, uuid, jsonb)')::oid, 'execute'), false)
union all select 'only payments saved by record_agency_payment are explicit (older payments untouched)',
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'explicit_allocation')
       and not exists (select 1 from public.agency_payments p
                       where coalesce((to_jsonb(p) ->> 'explicit_allocation')::boolean, false) and (to_jsonb(p) ->> 'request_id') is null);

-- Not pass/fail: compare by hand with pre-flight B2. They must be equal right after applying.
select (select count(*) from public.agency_payments) as agency_payments_now,
       (select count(*) from public.agency_payment_allocations) as allocations_now,
       (select coalesce(sum(amount), 0) from public.agency_payments) as paid_total_now,
       (select max(voucher_number) from public.agency_payments) as last_voucher_now;

rollback;
