-- Rollback for migrations/20261222_enquiry_alerts.sql. Removes the alert trigger, its function and its two tables.
-- Every enquiry is kept. pg_net stays enabled (harmless, and something else may use it by then).
-- To only switch alerts off, don't run this: `delete from public.enquiry_alert_settings;` is enough.
begin;
drop trigger if exists enquiries_send_alert on public.enquiries;
drop function if exists public.enquiries_send_alert();
drop table if exists public.enquiry_alerts;
drop table if exists public.enquiry_alert_settings;
commit;
