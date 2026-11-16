-- SUPABASE SQL EDITOR EDITION (20261014_verify). ONE read-only SELECT statement and nothing else, so the editor shows its
-- result (the editor only shows the result of the LAST statement, which in the other version is the closing "rollback").
-- A single SELECT cannot change data, settings or permissions. Expected: every row with a true/false "ok" is true,
-- rows where "ok" is empty are counts to note down - no names and no per-customer amounts.
select chk.check, chk.ok, null::text as value from (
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
union all select 'admin role may use both',
       coalesce(has_function_privilege('authenticated', to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)')::oid, 'execute')
            and has_function_privilege('authenticated', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)')::oid, 'execute'), false)
union all select 'visitors (anon) may use none',
       coalesce(not has_function_privilege('anon', to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)')::oid, 'execute')
            and not has_function_privilege('anon', to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)')::oid, 'execute')
            and not has_function_privilege('anon', to_regprocedure('public.agency_allocation_lines_check(uuid, uuid, jsonb)')::oid, 'execute'), false)
union all select 'only payments saved by record_agency_payment are explicit (older payments untouched)',
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agency_payments' and column_name = 'explicit_allocation')
       and not exists (select 1 from public.agency_payments p
                       where coalesce((to_jsonb(p) ->> 'explicit_allocation')::boolean, false) and (to_jsonb(p) ->> 'request_id') is null)
) chk
union all
select 'count: agency payments (note it down)', null, (select count(*) from public.agency_payments)::text
union all select 'count: agency allocations (note it down)', null, (select count(*) from public.agency_payment_allocations)::text
union all select 'total paid to agencies (note it down)', null, (select coalesce(sum(amount), 0) from public.agency_payments)::text
union all select 'last voucher number (note it down)', null, (select max(voucher_number) from public.agency_payments)::text;
