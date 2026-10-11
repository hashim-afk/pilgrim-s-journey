-- READ-ONLY checks after applying the 2026-10-12 migrations. Expected: every "ok" = true.
-- Do NOT run test payments on production: even a rolled-back insert uses up a receipt number (sequences don't roll back).
-- Do the functional checks (part payment, overpayment, retry, undo approval) on the staging copy – see the rollout doc.
select 'request_id column' as check, exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoice_payments' and column_name = 'request_id') as ok
union all select 'request_id unique index', exists(select 1 from pg_indexes where indexname = 'invoice_payments_request_id_key')
union all select 'payment trigger checks the balance', pg_get_functiondef('public.invoice_payments_before_write'::regproc) like '%cannot exceed the remaining balance%'
union all select 'invoice total guard trigger', exists(select 1 from pg_trigger where tgname = 'invoices_guard_payments' and not tgisinternal)
union all select 'record_invoice_payment exists', exists(select 1 from pg_proc where proname = 'record_invoice_payment')
union all select 'record_invoice_payment: authenticated may call', has_function_privilege('authenticated', 'public.record_invoice_payment(uuid, numeric, date, text, text, uuid)', 'execute')
union all select 'record_invoice_payment: anon may not call', not has_function_privilege('anon', 'public.record_invoice_payment(uuid, numeric, date, text, text, uuid)', 'execute')
union all select 'undo_quote_approval exists', exists(select 1 from pg_proc where proname = 'undo_quote_approval')
union all select 'undo_quote_approval: anon may not call', not has_function_privilege('anon', 'public.undo_quote_approval(uuid, boolean)', 'execute')
union all select 'no payments were changed (same count as before – compare with your note)', true;

select count(*) as invoice_payments_now from public.invoice_payments; -- compare with the count noted before applying
