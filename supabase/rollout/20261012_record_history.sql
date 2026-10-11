-- Records the two 2026-10-12 migrations in Supabase's migration history.
-- Run it in the SAME transaction as the migrations (see docs/rollout/2026-10-12-admin-audit.md, step 4), so the
-- history can never say "applied" when the change was rolled back, or the other way round.
-- Versions are 14 digits so they can't clash with each other or with the 8-digit file names in supabase/migrations/.
-- Safe to run more than once; does nothing if the history table doesn't exist.
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice 'supabase_migrations.schema_migrations not found: nothing recorded. Note the apply date in the rollout doc instead.';
    return;
  end if;
  insert into supabase_migrations.schema_migrations (version, name)
  values ('20261012000001', 'invoice_payment_guard'), ('20261012000002', 'undo_quote_approval')
  on conflict (version) do nothing;
end $$;
