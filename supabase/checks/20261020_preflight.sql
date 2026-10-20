-- READ-ONLY pre-flight for migrations/20261020_gallery_admin_read.sql. Runs in a read-only transaction that is rolled back.
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/checks/20261020_preflight.sql
-- Part A stops with "PRE-FLIGHT FAILED: ..." naming every problem. Part B is informational.
-- It reads catalog information and file COUNTS only; it never lists, reads or changes a file.
begin transaction read only;

do $$
declare
  missing text[] := '{}';
  c record;
  other text;
begin
  for c in select unnest(array['anon', 'authenticated']) as r loop
    if not exists (select 1 from pg_roles where rolname = c.r) then missing := missing || format('role %s', c.r); end if;
  end loop;
  if to_regclass('storage.objects') is null then missing := missing || 'table storage.objects'::text;
  else
    if not (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass) then
      missing := missing || 'row-level security on storage.objects'::text;
    end if;
    if not has_table_privilege('authenticated', 'storage.objects', 'select') then
      missing := missing || 'authenticated: SELECT on storage.objects'::text;
    end if;
    -- Creating a policy needs the table owner's rights.
    if not pg_has_role(current_user, (select relowner from pg_class where oid = 'storage.objects'::regclass), 'member') then
      missing := missing || format('%s may not create policies on storage.objects (not its owner)', current_user);
    end if;
  end if;
  if to_regclass('storage.buckets') is null then missing := missing || 'table storage.buckets'::text;
  elsif not exists (select 1 from storage.buckets where id = 'gallery' and public) then
    missing := missing || 'public bucket "gallery"'::text;
  end if;
  if to_regprocedure('public.is_admin()') is null then missing := missing || 'function public.is_admin()'::text; end if;
  -- The existing gallery policies this one sits beside.
  for c in select * from (values ('Admins can upload gallery photos', 'INSERT'), ('Admins can update gallery photos', 'UPDATE'),
                                 ('Admins can delete gallery photos', 'DELETE')) as v(p, cmd) loop
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = c.p and cmd = c.cmd) then
      missing := missing || format('policy "%s" (%s) on storage.objects', c.p, c.cmd);
    end if;
  end loop;
  -- Any OTHER policy that already lets someone read gallery files means the situation is not what this migration assumes.
  select string_agg(format('"%s" (%s, %s)', policyname, cmd, roles::text), ', ') into other
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and cmd in ('SELECT', 'ALL')
     and policyname <> 'Admins can read gallery photos'
     and (qual is null or qual like '%gallery%' or qual not like '%bucket_id%');
  if other is not null then missing := missing || format('no other read policy covering gallery, found: %s', other); end if;
  if array_length(missing, 1) > 0 then
    raise exception 'PRE-FLIGHT FAILED: %', array_to_string(missing, '; ');
  end if;
  raise notice 'pre-flight part A passed';
end $$;

-- B1. Already applied? Expected before the first run: false.
select 'policy "Admins can read gallery photos" already exists' as check,
       exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
               and policyname = 'Admins can read gallery photos') as value;
-- B2. Number of files to note (a count only): the migration must not change it.
select 'files in the gallery bucket' as check, count(*)::text as value from storage.objects where bucket_id = 'gallery';

rollback;
