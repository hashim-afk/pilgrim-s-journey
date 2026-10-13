-- Rollback for migrations/20261014_agency_payment_atomic.sql (history version 20261014000001).
-- Removes exactly four functions in schema public and the one migration-history row. Every agency payment, voucher
-- number and allocation is kept, and so are the new columns (request_id, explicit_allocation) and their indexes: the
-- app reads them, and keeping them keeps the record of which payments were saved with explicit allocations. Without
-- the functions the app falls back to saving payments the older way (explicit_allocation = false, like older payments).
--
-- This file contains its own BEGIN and COMMIT. Run it WITHOUT --single-transaction:
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/rollback/20261014_rollback.sql
-- In the Supabase SQL editor, paste and run the whole file as one query. Any STOP or other error rolls the whole
-- transaction back; in the SQL editor, then run `rollback;` before anything else.
-- It cannot tell which Supabase project it is connected to: always confirm the project before running it.
--
-- What it checks (see docs/rollout/2026-10-14-agency-payments.md, "Rollback"):
--  1. Before changing anything: the history table exists; history row 20261014000001 agency_payment_atomic exists
--     exactly once; the four functions exist with their exact signatures; no other function in public has their names.
--  2. It locks agency_payments and agency_payment_allocations against writes (SHARE mode, waits at most 5 seconds),
--     so nothing can save an agency payment or draw a voucher number between the snapshot and COMMIT.
--  3. Snapshot, compared again before COMMIT:
--     - every agency payment and allocation row in full (voucher numbers included) and their counts;
--     - the voucher number sequence;
--     - in schema public only: every other function (body, settings, security, grants), every table, view, sequence and
--       index (kind, row-level security, grants), column (type, not null, default, grants), constraint, index, trigger
--       and row-level security policy, by full definition.
--     Not covered: other schemas (auth, storage, ...), data in other tables, other sequences' values, ownership,
--     comments, types and extensions. The rollback itself changes none of these; the drops are RESTRICT.

begin;

-- 1. Pre-checks. Each failure stops before anything changes.
do $$
declare
  n int;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'STOP (pre-check): supabase_migrations.schema_migrations does not exist in this database. Nothing changed.';
  end if;
  select count(*) into n from supabase_migrations.schema_migrations
   where version = '20261014000001' and name = 'agency_payment_atomic';
  if n <> 1 then
    raise exception 'STOP (pre-check): history row 20261014000001 agency_payment_atomic found % times (expected 1). Wrong database, or already rolled back. Nothing changed.', n;
  end if;
  if to_regprocedure('public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)') is null
     or to_regprocedure('public.allocate_agency_advance(uuid, jsonb, uuid)') is null
     or to_regprocedure('public.agency_allocation_lines_check(uuid, uuid, jsonb)') is null
     or to_regprocedure('public.agency_allocation_lines_norm(jsonb)') is null then
    raise exception 'STOP (pre-check): one of the four 20261014 functions is missing in schema public. Nothing changed.';
  end if;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public'
     and p.proname in ('record_agency_payment', 'allocate_agency_advance',
                       'agency_allocation_lines_check', 'agency_allocation_lines_norm');
  if n <> 4 then
    raise exception 'STOP (pre-check): expected 4 matching functions in schema public, found %. Nothing changed.', n;
  end if;
end $$;

-- 2. Hold off agency payment writes until COMMIT (normally well under a second). Reading is not blocked. If a payment
--    is being saved right now, wait for it at most 5 seconds; after that the script stops and nothing has changed.
set local lock_timeout = '5s';
lock table public.agency_payments, public.agency_payment_allocations in share mode;

-- 3. Snapshot (transaction-local settings; no objects are created).
do $$
begin
  perform set_config('rb20261014.payments', coalesce(md5((select string_agg(to_jsonb(p)::text, ',' order by p.id) from public.agency_payments p)), 'empty'), true);
  perform set_config('rb20261014.allocations', coalesce(md5((select string_agg(to_jsonb(a)::text, ',' order by a.id) from public.agency_payment_allocations a)), 'empty'), true);
  perform set_config('rb20261014.counts', (select count(*) from public.agency_payments)::text || '/' || (select count(*) from public.agency_payment_allocations)::text, true);
  perform set_config('rb20261014.voucher_seq', (select last_value::text || '/' || is_called::text from public.voucher_number_seq), true);
  perform set_config('rb20261014.objects', md5(concat_ws(' | ',
      -- other functions: signature, kind, return type, body, security, volatility, settings, grants
      (select string_agg(p.oid::regprocedure::text || ':' || p.prokind::text || ':' || p.prorettype::regtype::text || ':'
                         || md5(coalesce(p.prosrc, '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':'
                         || coalesce(p.proconfig::text, '') || ':' || coalesce(p.proacl::text, ''),
                         ',' order by p.oid::regprocedure::text)
         from pg_proc p join pg_namespace s on s.oid = p.pronamespace
        where s.nspname = 'public'
          and p.proname not in ('record_agency_payment', 'allocate_agency_advance',
                           'agency_allocation_lines_check', 'agency_allocation_lines_norm')),
      -- tables, views, sequences, indexes: name, kind, row-level security, grants
      (select string_agg(c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':'
                         || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, ''), ',' order by c.relname)
         from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public'),
      -- columns: type, not null, default, column grants
      (select string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':'
                         || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':'
                         || coalesce(a.attacl::text, ''), ',' order by c.relname, a.attnum)
         from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace s on s.oid = c.relnamespace
         left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where s.nspname = 'public' and a.attnum > 0 and not a.attisdropped and c.relkind in ('r', 'p', 'v', 'm', 'f')),
      -- constraints (primary keys, unique, foreign keys, checks): full definitions
      (select string_agg(c.relname || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' order by c.relname, k.conname)
         from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'public'),
      -- indexes: full definitions
      (select string_agg(pg_get_indexdef(x.indexrelid), ',' order by pg_get_indexdef(x.indexrelid))
         from pg_index x join pg_class c on c.oid = x.indrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'public'),
      -- triggers: full definitions and enabled state
      (select string_agg(pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' order by c.relname, t.tgname)
         from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'public' and not t.tgisinternal),
      -- row-level security policies: command, permissive, roles and both expressions
      (select string_agg(c.relname || '.' || pol.polname || ':' || pol.polcmd::text || ':' || pol.polpermissive::text || ':'
                         || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':'
                         || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), ',' order by c.relname, pol.polname)
         from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'public'))), true);
end $$;

-- 4. Remove the four functions. RESTRICT (no CASCADE): if anything else depended on one of them, the drop fails and
--    nothing changes. Their grants go with them.
drop function public.allocate_agency_advance(uuid, jsonb, uuid) restrict;
drop function public.record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid) restrict;
drop function public.agency_allocation_lines_check(uuid, uuid, jsonb) restrict;
drop function public.agency_allocation_lines_norm(jsonb) restrict;

-- 5. Remove the history row; exactly one row must go.
do $$
declare
  n int;
begin
  delete from supabase_migrations.schema_migrations
   where version = '20261014000001' and name = 'agency_payment_atomic';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'STOP (history): deleted % history rows (expected 1). Nothing changed.', n;
  end if;
end $$;

-- 6. Validation BEFORE COMMIT: compare with the snapshot. Every problem is listed in one exception, and the whole
--    transaction rolls back.
do $$
declare
  bad text[] := '{}';
  n int;
begin
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public'
     and p.proname in ('record_agency_payment', 'allocate_agency_advance',
                       'agency_allocation_lines_check', 'agency_allocation_lines_norm');
  if n <> 0 then bad := bad || format('%s of the four functions still in schema public', n); end if;
  select count(*) into n from supabase_migrations.schema_migrations where version = '20261014000001';
  if n <> 0 then bad := bad || format('%s history rows for 20261014000001 remain', n); end if;

  if coalesce(md5((select string_agg(to_jsonb(p)::text, ',' order by p.id) from public.agency_payments p)), 'empty') <> current_setting('rb20261014.payments') then
    bad := bad || 'agency payments changed'::text;
  end if;
  if coalesce(md5((select string_agg(to_jsonb(a)::text, ',' order by a.id) from public.agency_payment_allocations a)), 'empty') <> current_setting('rb20261014.allocations') then
    bad := bad || 'allocations changed'::text;
  end if;
  if (select count(*) from public.agency_payments)::text || '/' || (select count(*) from public.agency_payment_allocations)::text <> current_setting('rb20261014.counts') then
    bad := bad || 'payment or allocation counts changed'::text;
  end if;
  if (select last_value::text || '/' || is_called::text from public.voucher_number_seq) <> current_setting('rb20261014.voucher_seq') then
    bad := bad || 'voucher number sequence changed'::text;
  end if;
  if md5(concat_ws(' | ',
    -- other functions: signature, kind, return type, body, security, volatility, settings, grants
    (select string_agg(p.oid::regprocedure::text || ':' || p.prokind::text || ':' || p.prorettype::regtype::text || ':'
                       || md5(coalesce(p.prosrc, '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':'
                       || coalesce(p.proconfig::text, '') || ':' || coalesce(p.proacl::text, ''),
                       ',' order by p.oid::regprocedure::text)
       from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname = 'public'
        and p.proname not in ('record_agency_payment', 'allocate_agency_advance',
                         'agency_allocation_lines_check', 'agency_allocation_lines_norm')),
    -- tables, views, sequences, indexes: name, kind, row-level security, grants
    (select string_agg(c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':'
                       || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, ''), ',' order by c.relname)
       from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public'),
    -- columns: type, not null, default, column grants
    (select string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':'
                       || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':'
                       || coalesce(a.attacl::text, ''), ',' order by c.relname, a.attnum)
       from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace s on s.oid = c.relnamespace
       left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where s.nspname = 'public' and a.attnum > 0 and not a.attisdropped and c.relkind in ('r', 'p', 'v', 'm', 'f')),
    -- constraints (primary keys, unique, foreign keys, checks): full definitions
    (select string_agg(c.relname || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' order by c.relname, k.conname)
       from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public'),
    -- indexes: full definitions
    (select string_agg(pg_get_indexdef(x.indexrelid), ',' order by pg_get_indexdef(x.indexrelid))
       from pg_index x join pg_class c on c.oid = x.indrelid join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public'),
    -- triggers: full definitions and enabled state
    (select string_agg(pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' order by c.relname, t.tgname)
       from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and not t.tgisinternal),
    -- row-level security policies: command, permissive, roles and both expressions
    (select string_agg(c.relname || '.' || pol.polname || ':' || pol.polcmd::text || ':' || pol.polpermissive::text || ':'
                       || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':'
                       || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), ',' order by c.relname, pol.polname)
       from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public'))) <> current_setting('rb20261014.objects') then
    bad := bad || 'another object in schema public changed'::text;
  end if;

  -- The new columns and indexes are kept on purpose.
  select count(*) into n from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'agency_payments' and column_name in ('request_id', 'explicit_allocation'))
       or (table_name = 'agency_payment_allocations' and column_name = 'request_id'));
  if n <> 3 then bad := bad || format('%s of the 3 kept columns present', n); end if;
  if to_regclass('public.agency_payments_request_id_key') is null
     or to_regclass('public.agency_payment_allocations_request_bill_key') is null then
    bad := bad || 'a kept unique index is missing'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'STOP (validation): %. The whole transaction is rolled back; nothing changed.', array_to_string(bad, '; ');
  end if;
end $$;

commit;

-- 7. Read-only evidence after the commit. Expected: functions_left 0, history_row_left 0, columns_kept true,
--    indexes_kept true; payments, allocations and explicit_payments equal to the counts before the rollback.
select (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
         where s.nspname = 'public'
           and p.proname in ('record_agency_payment', 'allocate_agency_advance',
                       'agency_allocation_lines_check', 'agency_allocation_lines_norm')) as functions_left,
       (select count(*) from supabase_migrations.schema_migrations where version = '20261014000001') as history_row_left,
       (select count(*) from public.agency_payments) as payments,
       (select count(*) from public.agency_payment_allocations) as allocations,
       (select count(*) from public.agency_payments where explicit_allocation) as explicit_payments,
       (select count(*) = 3 from information_schema.columns
         where table_schema = 'public'
           and ((table_name = 'agency_payments' and column_name in ('request_id', 'explicit_allocation'))
             or (table_name = 'agency_payment_allocations' and column_name = 'request_id'))) as columns_kept,
       (to_regclass('public.agency_payments_request_id_key') is not null
        and to_regclass('public.agency_payment_allocations_request_bill_key') is not null) as indexes_kept;
