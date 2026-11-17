-- SUPABASE SQL EDITOR EDITION (production inventory, 17 Nov). ONE read-only SELECT statement and nothing else.
-- It counts rows only. It shows no names, phone numbers, emails or amounts - except the website section names
-- (packages, departures, ...) and their last-saved dates, which are not personal data.
-- A single SELECT cannot change data, settings or permissions.
select 'admin sign-in accounts (auth users)' as item, (select count(*) from auth.users)::text as value
union all select 'admin email allow-list (admin_emails)', (select count(*) from public.admin_emails)::text
union all select 'website sections saved (site_content)',
       coalesce((select string_agg(key || ' (saved ' || to_char(updated_at, 'YYYY-MM-DD') || ')', ', ' order by key) from public.site_content), 'none')
union all select 'website edit history (site_content_history)', (select count(*) from public.site_content_history)::text
union all select 'website hotels (site_hotels)', (select count(*) from public.site_hotels)::text
union all select 'admin hotel list (hotels)', (select count(*) from public.hotels)::text
union all select 'enquiries', (select count(*) from public.enquiries)::text
union all select 'quotes (package_quotes)', (select count(*) from public.package_quotes)::text
union all select 'invoices', (select count(*) from public.invoices)::text
union all select 'invoices marked cancelled', (select count(*) from public.invoices where cancelled)::text
union all select 'customer payments / receipts (invoice_payments)', (select count(*) from public.invoice_payments)::text
union all select 'agencies', (select count(*) from public.agencies)::text
union all select 'agency bills', (select count(*) from public.agency_bills)::text
union all select 'agency payments / vouchers', (select count(*) from public.agency_payments)::text
union all select 'agency allocations', (select count(*) from public.agency_payment_allocations)::text
union all select 'tickets', (select count(*) from public.tickets)::text
union all select 'ticket payments', (select count(*) from public.ticket_payments)::text
union all select 'attached files recorded (attachments)', (select count(*) from public.attachments)::text
union all select 'stored files: gallery bucket', (select count(*) from storage.objects where bucket_id = 'gallery')::text
union all select 'stored files: proofs bucket', (select count(*) from storage.objects where bucket_id = 'proofs')::text
union all select 'rows that look like tests (name starts with TEST): invoices',
       (select count(*) from public.invoices i where (to_jsonb(i) ->> 'customer_name') ilike 'test%')::text
union all select 'rows that look like tests (name starts with TEST): agencies',
       (select count(*) from public.agencies a where (to_jsonb(a) ->> 'name') ilike 'test%')::text;
