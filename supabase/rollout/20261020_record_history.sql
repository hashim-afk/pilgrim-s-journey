-- Records migrations/20261020_gallery_admin_read.sql in Supabase's migration history.
-- Run it in the SAME transaction as the migration. Safe to run more than once; does nothing without the history table.
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice 'supabase_migrations.schema_migrations not found: nothing recorded.';
    return;
  end if;
  insert into supabase_migrations.schema_migrations (version, name)
  values ('20261020000001', 'gallery_admin_read')
  on conflict (version) do nothing;
end $$;
