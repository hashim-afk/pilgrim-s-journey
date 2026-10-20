-- Minimal copy of Supabase's storage tables and the CURRENT storage policies, for testing
-- migrations/20261020_gallery_admin_read.sql on a throwaway local Postgres (load after bootstrap.sql).
-- Policies mirror both live projects as read on 2026-10-19/20 (staging and production identical): gallery has admin
-- INSERT, UPDATE and DELETE but no SELECT; proofs has all four. Never run this against a real database.
set client_min_messages = warning; -- quiet "policy does not exist, skipping" on a fresh database
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default now(),
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant all on storage.objects to anon, authenticated; -- as on Supabase: access is decided by the policies
grant select on storage.buckets to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('gallery', 'gallery', true, 8388608, array['image/jpeg', 'image/png', 'image/webp']),
  ('proofs', 'proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "Admins can upload gallery photos" on storage.objects;
create policy "Admins can upload gallery photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'gallery' and public.is_admin());
drop policy if exists "Admins can update gallery photos" on storage.objects;
create policy "Admins can update gallery photos" on storage.objects for update to authenticated
  using (bucket_id = 'gallery' and public.is_admin());
drop policy if exists "Admins can delete gallery photos" on storage.objects;
create policy "Admins can delete gallery photos" on storage.objects for delete to authenticated
  using (bucket_id = 'gallery' and public.is_admin());
drop policy if exists "admins read proofs" on storage.objects;
create policy "admins read proofs" on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and public.is_admin());
drop policy if exists "admins upload proofs" on storage.objects;
create policy "admins upload proofs" on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and public.is_admin());
drop policy if exists "admins update proofs" on storage.objects;
create policy "admins update proofs" on storage.objects for update to authenticated
  using (bucket_id = 'proofs' and public.is_admin()) with check (bucket_id = 'proofs' and public.is_admin());
drop policy if exists "admins delete proofs" on storage.objects;
create policy "admins delete proofs" on storage.objects for delete to authenticated
  using (bucket_id = 'proofs' and public.is_admin());
