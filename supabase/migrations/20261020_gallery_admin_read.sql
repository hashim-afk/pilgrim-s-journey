-- Signed-in admins can read (see) the files in the public "gallery" storage bucket.
--
-- Why: the bucket has admin upload, update and delete policies but no read policy. Storage removes a file by deleting
-- its storage.objects row as the signed-in admin, and a row the admin cannot see is never matched, so a removal
-- answers "OK" and removes nothing (staging check 2026-10-20: a simulated admin could see 0 of 2 gallery files).
--
-- Effect: only admins (public.is_admin(), as in the existing gallery policies) can see gallery file rows, which lets
-- their removals actually remove files and lets them list the bucket. Visitors are unaffected: the bucket is public,
-- so its files are served by public URL whatever this policy says, and anonymous users still cannot list it.
-- Nothing else changes: no other policy, bucket, file or table.
--
-- RELEASE ORDER: on production only together with or after the Hotels deletion fix (I16), never before. The older
-- Hotels code removes photo files BEFORE deleting the hotel record; this policy makes those removals real.
-- See docs/rollout/2026-10-20-gallery-read-policy.md.
drop policy if exists "Admins can read gallery photos" on storage.objects;
create policy "Admins can read gallery photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'gallery' and public.is_admin());
