-- READ-ONLY checks after applying migrations/20261020_gallery_admin_read.sql. Expected: every "ok" = true
-- (all false before the migration; none is always true). Runs in a read-only transaction that is rolled back.
-- It checks definitions only; it never lists, reads or changes a file. The real-world proof that removals now work is
-- a separate, separately approved test (docs/rollout/2026-10-20-gallery-read-policy.md, "Test 1").
begin transaction read only;

with p as (
  select * from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Admins can read gallery photos'
)
select 'policy "Admins can read gallery photos" exists once' as check, (select count(*) = 1 from p) as ok
union all select 'it is a SELECT (read) policy', coalesce((select cmd = 'SELECT' from p), false)
union all select 'only for signed-in users (authenticated)', coalesce((select roles = '{authenticated}'::name[] from p), false)
union all select 'permissive, like the other gallery policies', coalesce((select permissive = 'PERMISSIVE' from p), false)
union all select 'only gallery files, only for admins',
       coalesce((select replace(qual, 'public.', '') = '((bucket_id = ''gallery''::text) AND is_admin())' and with_check is null from p), false)
union all select 'recorded once in the migration history',
       coalesce(to_regclass('supabase_migrations.schema_migrations') is not null
                and (select count(*) = 1 from supabase_migrations.schema_migrations
                      where version = '20261020000001' and name = 'gallery_admin_read'), false);

-- Not pass/fail: every gallery policy now, for comparison with the pre-flight. Expected: the three existing ones
-- unchanged plus the new read policy.
select policyname, cmd, roles::text, coalesce(qual, '') as using_expr, coalesce(with_check, '') as check_expr
  from pg_policies where schemaname = 'storage' and tablename = 'objects'
   and (coalesce(qual, '') || coalesce(with_check, '')) like '%gallery%'
 order by policyname;
-- Not pass/fail: compare with pre-flight B2. They must be equal.
select 'files in the gallery bucket' as check, count(*)::text as value from storage.objects where bucket_id = 'gallery';

rollback;
