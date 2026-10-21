-- Records migrations/20261018_site_hotels.sql in Supabase's migration history, with the SAME version and name that
-- production recorded on 18 Oct 2026 (20261018102024, site_hotels), so staging's history matches production's.
-- Run it in the SAME transaction as the migration. Safe to run more than once; does nothing without the history table.
-- Production's row also stores the SQL it ran (statements); like the other rows recorded by these scripts, this one
-- leaves statements empty. Production's later row 20261018102042 enable_http_ext_temp is deliberately NOT recorded:
-- it is not part of this repository and staging does not need it.
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice 'supabase_migrations.schema_migrations not found: nothing recorded.';
    return;
  end if;
  insert into supabase_migrations.schema_migrations (version, name)
  values ('20261018102024', 'site_hotels')
  on conflict (version) do nothing;
end $$;
