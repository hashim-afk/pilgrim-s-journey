-- Hotels page: the hotels shown on the public /hotels page, managed under Admin → Hotels.
-- Separate from public.hotels (the package builder's private rate sheet), which is not changed.
-- Images live in the public "gallery" bucket under hotels/<hotel id>/; `images` lists them in order:
--   [{ "path": "hotels/<id>/x.jpg", "url": "https://…/x.jpg", "source": "where the photo came from (internal)" }]
-- `cover` is the path of the image shown on the card (null = placeholder).

create table if not exists public.site_hotels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  city text not null check (city in ('makkah', 'madina')),
  category text not null default 'none' check (category in ('none', 'economy', 'economy_plus', '3_star', '4_star', '5_star')),
  distance_m integer check (distance_m is null or (distance_m > 0 and distance_m <= 50000)),
  shuttle boolean not null default false,
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 12),
  cover text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- The same hotel can't be listed twice in one city.
create unique index if not exists site_hotels_name_city_key on public.site_hotels (lower(btrim(name)), city);
create index if not exists site_hotels_city_idx on public.site_hotels (city, sort_order);

create or replace function public.site_hotels_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.name := btrim(new.name);
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.created_at := old.created_at; end if;
  return new;
end; $$;
drop trigger if exists site_hotels_touch on public.site_hotels;
create trigger site_hotels_touch before insert or update on public.site_hotels
  for each row execute function public.site_hotels_touch();

alter table public.site_hotels enable row level security;
drop policy if exists "anyone reads site hotels" on public.site_hotels;
create policy "anyone reads site hotels" on public.site_hotels for select using (true);
drop policy if exists "admins manage site hotels" on public.site_hotels;
create policy "admins manage site hotels" on public.site_hotels for all using (public.is_admin()) with check (public.is_admin());

-- The initial hotels, exactly as supplied by the agency. Nothing is filled in that wasn't given.
insert into public.site_hotels (name, city, category, distance_m, shuttle, sort_order) values
  ('AJWA ZIAFA',            'makkah', 'none',   null, true,  1),
  ('QILA AJYAD',            'makkah', 'none',   1100, true,  2),
  ('LOLO TOUHEED',          'makkah', 'none',   950,  false, 3),
  ('JAFRIA (MASAR AL-AEZ)', 'makkah', 'none',   700,  false, 4),
  ('JAWRA BAIT',            'makkah', 'none',   650,  false, 5),
  ('BLORA TUR DURRA',       'makkah', 'none',   400,  false, 6),
  ('EMAR ANDULUSIA',        'makkah', '3_star', 350,  false, 7),
  ('VOVO',                  'makkah', '5_star', null, true,  8),
  ('KISWA TOWER',           'makkah', '4_star', 1000, true,  9),
  ('ROU AL SALAM',          'madina', 'none',   900,  false, 1),
  ('DAR AJYAL 1',           'madina', 'none',   800,  false, 2),
  ('DYAR HIJAZ',            'madina', 'none',   600,  false, 3),
  ('ASAR PLUS',             'madina', 'none',   550,  false, 4),
  ('RUA KHAIR',             'madina', 'none',   400,  false, 5),
  ('WIDYAR',                'madina', 'none',   400,  false, 6),
  ('RUA TAIBA',             'madina', 'none',   200,  false, 7),
  ('NOVOTEL',               'madina', '4_star', 150,  false, 8),
  ('KINAN MADINA',          'madina', 'none',   900,  false, 9)
on conflict do nothing;

-- Initial photos (applied 18 Oct 2026): genuine exterior photos for 4 hotels whose identity could be confirmed
-- (VOVO = voco Makkah, KISWA TOWER = Al Kiswah Towers Hotel, EMAR ANDULUSIA = Emaar Andalusia, NOVOTEL = Novotel Madinah)
-- were copied into gallery/hotels/<id>/ and their source pages recorded in images[].source. The other 14 show a placeholder
-- until the agency uploads a photo from Admin → Hotels. The page's opening photo is gallery/hotels/page/hero-al-kiswah-towers.jpg.
