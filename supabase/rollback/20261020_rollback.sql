-- Rollback for migrations/20261020_gallery_admin_read.sql (history version 20261020000001).
-- Removes exactly one storage policy, "Admins can read gallery photos", and the one migration-history row.
-- Every file, bucket and other policy is kept. Afterwards admins can no longer see gallery files again, so gallery,
-- poster and hotel photo removals go back to answering "OK" without removing anything; the app reports that as
-- "deletion not confirmed" (it never claims a file was deleted unless storage names it as removed).
--
-- This file contains its own BEGIN and COMMIT. Run it WITHOUT --single-transaction:
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/rollback/20261020_rollback.sql
-- In the Supabase SQL editor, paste and run the whole file as one query. Any STOP or other error rolls the whole
-- transaction back; in the SQL editor, then run `rollback;` before anything else.
-- It cannot tell which Supabase project it is connected to: always confirm the project before running it.
--
-- What it checks:
--  1. Before changing anything: the history table exists; history row 20261020000001 gallery_admin_read exists exactly
--     once; the policy exists exactly once with exactly the migration's definition (SELECT, authenticated, permissive,
--     gallery + is_admin(), no WITH CHECK).
--  2. Snapshot of every OTHER policy on storage.objects (name, command, roles, expressions) and the number of files
--     per bucket, compared again before COMMIT.
--     Not covered: other tables and schemas. The rollback changes none of them.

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
   where version = '20261020000001' and name = 'gallery_admin_read';
  if n <> 1 then
    raise exception 'STOP (pre-check): history row 20261020000001 gallery_admin_read found % times (expected 1). Wrong database, or already rolled back. Nothing changed.', n;
  end if;
  select count(*) into n from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname = 'Admins can read gallery photos'
     and cmd = 'SELECT' and roles = '{authenticated}'::name[] and permissive = 'PERMISSIVE' and with_check is null
     and replace(qual, 'public.', '') = '((bucket_id = ''gallery''::text) AND is_admin())';
  if n <> 1 then
    raise exception 'STOP (pre-check): policy "Admins can read gallery photos" with the expected definition found % times (expected 1). It may have been changed by hand. Nothing changed.', n;
  end if;
end $$;

-- 2. Snapshot of everything else this could possibly touch.
create temporary table rb_20261020_before on commit drop as
select (select string_agg(format('%s|%s|%s|%s|%s|%s', policyname, permissive, cmd, roles::text, coalesce(qual, ''), coalesce(with_check, '')),
                          E'\n' order by policyname)
          from pg_policies where schemaname = 'storage' and tablename = 'objects'
           and policyname <> 'Admins can read gallery photos') as other_policies,
       (select string_agg(bucket_id || ':' || n, ',' order by bucket_id)
          from (select bucket_id, count(*) as n from storage.objects group by bucket_id) x) as files_per_bucket;

-- 3. The change.
drop policy "Admins can read gallery photos" on storage.objects;
delete from supabase_migrations.schema_migrations where version = '20261020000001' and name = 'gallery_admin_read';

-- 4. Post-checks, before COMMIT.
do $$
declare
  b record;
  now_policies text;
  now_files text;
begin
  select * into b from rb_20261020_before;
  select string_agg(format('%s|%s|%s|%s|%s|%s', policyname, permissive, cmd, roles::text, coalesce(qual, ''), coalesce(with_check, '')),
                    E'\n' order by policyname)
    into now_policies from pg_policies where schemaname = 'storage' and tablename = 'objects';
  select string_agg(bucket_id || ':' || n, ',' order by bucket_id)
    into now_files from (select bucket_id, count(*) as n from storage.objects group by bucket_id) x;
  if now_policies is distinct from b.other_policies then
    raise exception 'STOP (post-check): the other storage policies are not exactly as before. Rolled back; nothing changed.';
  end if;
  if now_files is distinct from b.files_per_bucket then
    raise exception 'STOP (post-check): the number of files changed. Rolled back; nothing changed.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261020000001') then
    raise exception 'STOP (post-check): history row 20261020000001 is still there. Rolled back; nothing changed.';
  end if;
  raise notice 'rollback checks passed: only the gallery read policy and its history row were removed';
end $$;

commit;
