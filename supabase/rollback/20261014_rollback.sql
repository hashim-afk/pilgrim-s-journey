-- Rollback for migrations/20261014_agency_payment_atomic.sql.
-- Removes only the new functions. Every agency payment, voucher number and allocation is kept, and so are the new
-- columns (request_id, explicit_allocation) and their indexes: the app reads them, and keeping them keeps the record of
-- which payments were saved with explicit allocations. Without the functions the app falls back to saving payments the
-- older way (those payments get explicit_allocation = false and behave like all older payments).
-- Run in one transaction:
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/rollback/20261014_rollback.sql
drop function if exists public.allocate_agency_advance(uuid, jsonb, uuid);
drop function if exists public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid);
drop function if exists public.agency_allocation_lines_check(uuid, uuid, jsonb);
drop function if exists public.agency_allocation_lines_norm(jsonb);
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20261014000001';
  end if;
end $$;
