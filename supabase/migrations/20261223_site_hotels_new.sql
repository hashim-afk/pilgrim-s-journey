-- Ten hotels that were not on the website yet: seven from the hotel files and three from the package posters
-- (both shared in December 2026). Distance, shuttle and category are copied from the posters dated 15 and 22 Dec 2026;
-- six hotels are not on the posters, so theirs come from other agencies' published figures, checked
-- against map pins where possible. All distances are approximate and the website shows them as "About … m".
-- Photos, area and facilities are in src/lib/hotel-details.ts (matched by name and city).
-- Data only, safe to run twice. Deploy the website first: until then these would show as plain names.
insert into public.site_hotels (name, city, category, distance_m, shuttle, sort_order) values
  ('JADDA AL KHALIL',         'makkah', 'none',   1200, false, 10),
  ('HIBA HIJRA 5',            'makkah', 'none',   800,  false, 11),
  ('JAWHARAT DIYAR AL MATAR', 'makkah', 'none',   1300, false, 12),
  ('TARA AL JAWHARA',         'makkah', 'none',   800,  false, 13),
  ('BLORA MOAZAN',            'makkah', 'none',   400,  false, 14),
  ('MULTAQA IBADAT',          'makkah', 'none',   800,  false, 15),
  ('ZAWAR INTERNATIONAL',     'madina', '3_star', 200,  false, 10),
  ('NAJOOM AL FIDDI',         'madina', 'none',   null, true,  11),
  ('RUA ZEHBI',               'madina', 'none',   550,  false, 12),
  ('KARAM GOLDEN',            'madina', 'none',   300,  false, 13)
on conflict do nothing;
