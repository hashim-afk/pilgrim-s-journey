-- Umrah package advertisements (posters) are kept as their own list in site_content, separate from the group photos ("gallery").
-- The poster files go in the existing public "gallery" storage bucket under posters/, which only admins can write to.
alter table public.site_content drop constraint site_content_key_check;
alter table public.site_content add constraint site_content_key_check check (key = any (array['packages','departures','estimator','payment','gallery','posters']));
