-- Eight hotels from the files shared in December 2026 that were not on the website yet.
-- Distance, shuttle and category were not given, so they stay empty; fill them in under Admin → Hotels.
-- Their photos, area and facilities are in src/lib/hotel-details.ts (matched by name and city).
-- Data only, safe to run twice. Deploy the website first: until then these would show as plain names.
insert into public.site_hotels (name, city, category, distance_m, shuttle, sort_order) values
  ('ARAFAT AL DHAHBIYA',      'makkah', 'none', null, false, 10),
  ('JADDA AL KHALIL',         'makkah', 'none', null, false, 11),
  ('JAWHARAT DIYAR AL MATAR', 'makkah', 'none', null, false, 12),
  ('TARA AL JAWHARA',         'makkah', 'none', null, false, 13),
  ('BLORA MOAZAN',            'makkah', 'none', null, false, 14),
  ('MULTAQA IBADAT',          'makkah', 'none', null, false, 15),
  ('RUA ZEHBI',               'madina', 'none', null, false, 10),
  ('KARAM GOLDEN',            'madina', 'none', null, false, 11)
on conflict do nothing;
