-- READ-ONLY checks after applying migrations/20261018_site_hotels.sql (with rollout/20261018_record_history.sql).
-- Expected: every "ok" = true (all false before the migration; none is always true). Runs in a read-only transaction
-- that is rolled back. It reads definitions and row COUNTS only.
begin transaction read only;

with t as (select to_regclass('public.site_hotels') as rel)
select 'table public.site_hotels exists' as check, (select rel is not null from t) as ok
union all select 'row-level security is on',
       coalesce((select relrowsecurity from pg_class where oid = (select rel from t)), false)
union all select 'trigger site_hotels_touch: before insert or update, sets updated_at := now() (the version)',
       coalesce((select pg_get_triggerdef(tg.oid) like '%BEFORE INSERT OR UPDATE%FOR EACH ROW EXECUTE FUNCTION site_hotels_touch()%'
                   from pg_trigger tg where tg.tgrelid = (select rel from t) and tg.tgname = 'site_hotels_touch' and not tg.tgisinternal), false)
       and coalesce((select prosrc like '%new.updated_at := now()%' from pg_proc
                       where oid = to_regprocedure('public.site_hotels_touch()')), false)
union all select 'policy "anyone reads site hotels": SELECT for everyone',
       exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_hotels'
               and policyname = 'anyone reads site hotels' and cmd = 'SELECT' and qual = 'true')
union all select 'policy "admins manage site hotels": everything, admins only',
       exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_hotels'
               and policyname = 'admins manage site hotels' and cmd = 'ALL'
               and replace(qual, 'public.', '') = 'is_admin()' and replace(with_check, 'public.', '') = 'is_admin()')
union all select 'unique hotel name per city',
       exists (select 1 from pg_index i where i.indrelid = (select rel from t) and i.indisunique
               and pg_get_indexdef(i.indexrelid) like '%(lower(btrim(name)), city)%')
-- Table privileges the app needs, one per line so a missing one is named. Each privilege is checked on its own:
-- has_table_privilege with a list ('select,insert,...') is true if ANY of them is held. Required = what the app uses:
-- visitors (anon) read the public Hotels page; admins (authenticated) read, add, save and delete hotels. The rules
-- decide who may actually write. Production grants these and more (anon writes, REFERENCES, TRIGGER, TRUNCATE);
-- the extras are not required here.
union all select 'grant: anon may SELECT (public Hotels page)',
       coalesce(has_table_privilege('anon', (select rel from t), 'select'), false)
union all select 'grant: authenticated may SELECT',
       coalesce(has_table_privilege('authenticated', (select rel from t), 'select'), false)
union all select 'grant: authenticated may INSERT (add a hotel)',
       coalesce(has_table_privilege('authenticated', (select rel from t), 'insert'), false)
union all select 'grant: authenticated may UPDATE (save a hotel, photo clean-up fence)',
       coalesce(has_table_privilege('authenticated', (select rel from t), 'update'), false)
union all select 'grant: authenticated may DELETE (delete a hotel)',
       coalesce(has_table_privilege('authenticated', (select rel from t), 'delete'), false)
union all select 'recorded in the migration history as 20261018102024 site_hotels (as on production)',
       coalesce(to_regclass('supabase_migrations.schema_migrations') is not null
                and (select count(*) = 1 from supabase_migrations.schema_migrations
                      where version = '20261018102024' and name = 'site_hotels'), false);

-- Not pass/fail: right after a first apply on staging, expect 18 hotels and none with photos (production's 4 photos
-- were copied by hand and are not part of the migration).
select 'hotels (count only)' as check,
       case when to_regclass('public.site_hotels') is null then 'no table'
            else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.site_hotels', false, true, '')))[1]::text end as value
union all select 'hotels with photos (count only)',
       case when to_regclass('public.site_hotels') is null then 'no table'
            else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.site_hotels where jsonb_array_length(images) > 0', false, true, '')))[1]::text end;

rollback;
