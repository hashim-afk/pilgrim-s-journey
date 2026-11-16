-- SUPABASE SQL EDITOR EDITION (20261012_verify). ONE read-only SELECT statement and nothing else, so the editor shows its
-- result (the editor only shows the result of the LAST statement, which in the other version is the closing "rollback").
-- A single SELECT cannot change data, settings or permissions. Expected: every row with a true/false "ok" is true,
-- rows where "ok" is empty are counts to note down - no names and no per-customer amounts.
select chk.check, chk.ok, null::text as value from (
select 'request_id column (uuid)' as check, exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments' and column_name = 'request_id' and data_type = 'uuid') as ok
union all select 'request_id unique index', exists(select 1 from pg_index x join pg_class c on c.oid = x.indexrelid where c.relname = 'invoice_payments_request_id_key' and x.indrelid = 'public.invoice_payments'::regclass and x.indisunique)
union all select 'payment trigger checks the balance', pg_get_functiondef('public.invoice_payments_before_write'::regproc) like '%cannot exceed the remaining balance%'
union all select 'payment trigger still sets receipt numbers', pg_get_functiondef('public.invoice_payments_before_write'::regproc) like '%receipt_number_seq%'
union all select 'invoice total guard trigger', exists(select 1 from pg_trigger where tgname = 'invoices_guard_payments' and tgrelid = 'public.invoices'::regclass and not tgisinternal)
union all select 'record_invoice_payment exists', to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)') is not null
union all select 'record_invoice_payment refuses a reused request id with other details', coalesce(pg_get_functiondef(to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)')) like '%already used for a different payment%', false)
union all select 'record_invoice_payment: authenticated may use', coalesce(has_function_privilege('authenticated', to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)')::oid, 'execute'), false)
union all select 'record_invoice_payment: anon may not use', coalesce(not has_function_privilege('anon', to_regprocedure('public.record_invoice_payment(uuid, numeric, date, text, text, uuid)')::oid, 'execute'), false)
union all select 'undo_quote_approval exists', to_regprocedure('public.undo_quote_approval(uuid, boolean)') is not null
union all select 'undo_quote_approval: authenticated may use', coalesce(has_function_privilege('authenticated', to_regprocedure('public.undo_quote_approval(uuid, boolean)')::oid, 'execute'), false)
union all select 'undo_quote_approval: anon may not use', coalesce(not has_function_privilege('anon', to_regprocedure('public.undo_quote_approval(uuid, boolean)')::oid, 'execute'), false)
) chk
union all
select 'count: customer payments (note it down)', null, (select count(*) from public.invoice_payments)::text;
