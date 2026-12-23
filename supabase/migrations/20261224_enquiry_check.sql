-- Spam check for the website's enquiry form, step 1 of 2 (additive: nothing that works today changes).
--
-- Why: visitors could insert into public.enquiries directly with the site's public key, so a script could fill the
-- admin's enquiry list without ever opening the website. A tick box on the page alone would not stop that.
--
-- How: the browser asks for a small sum (enquiry_challenge), works it out when the visitor ticks "I'm not a robot",
-- and sends the answer with the enquiry (submit_enquiry). The database checks the answer itself. Each answer works
-- once and for 30 minutes. No outside service, account or cookie is involved, and nothing about the visitor is kept.
--
-- The sum: find the whole number n (0 to 50,000) for which sha256(salt || n) equals the challenge. The signature
-- (HMAC with a secret only the database knows) proves the challenge came from here, so none has to be stored first.
--
-- RELEASE ORDER: this file, then the website that uses it, then 20261225_enquiry_check_required.sql.

create table if not exists public.enquiry_check_secret (
  only_row boolean primary key default true check (only_row),
  secret bytea not null
);
create table if not exists public.enquiry_checks_used (
  challenge text primary key,
  used_at timestamptz not null default now()
);
-- No policies and no grants: only the two functions below can reach these tables.
alter table public.enquiry_check_secret enable row level security;
alter table public.enquiry_checks_used enable row level security;
revoke all on public.enquiry_check_secret, public.enquiry_checks_used from public, anon, authenticated;

create or replace function public.enquiry_challenge()
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  k bytea;
  -- The time it stops working is part of the salt, so it is covered by the signature.
  v_salt text := encode(gen_random_bytes(16), 'hex') || '.' || floor(extract(epoch from now() + interval '30 minutes'))::bigint || '.';
  r bytea := gen_random_bytes(4);
  n bigint;
  c text;
begin
  select secret into strict k from public.enquiry_check_secret;
  n := (get_byte(r, 0)::bigint * 16777216 + get_byte(r, 1) * 65536 + get_byte(r, 2) * 256 + get_byte(r, 3)) % 50001;
  c := encode(sha256(convert_to(v_salt || n, 'UTF8')), 'hex');
  return jsonb_build_object('salt', v_salt, 'challenge', c, 'max', 50000,
    'signature', encode(hmac(convert_to(v_salt || c, 'UTF8'), k, 'sha256'), 'hex'));
end $$;

create or replace function public.submit_enquiry(p_check jsonb, p_enquiry jsonb)
returns void
language plpgsql volatile security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  k bytea;
  v_salt text := coalesce(p_check->>'salt', '');
  c text := coalesce(p_check->>'challenge', '');
begin
  select secret into strict k from public.enquiry_check_secret;
  if encode(hmac(convert_to(v_salt || c, 'UTF8'), k, 'sha256'), 'hex') is distinct from p_check->>'signature'
     or encode(sha256(convert_to(v_salt || coalesce(p_check->>'number', ''), 'UTF8')), 'hex') is distinct from c then
    raise exception 'enquiry_check_failed';
  end if;
  -- Only reached with our own signature, so the salt has the form written above.
  if split_part(v_salt, '.', 2)::bigint < extract(epoch from now()) then
    raise exception 'enquiry_check_expired';
  end if;

  delete from public.enquiry_checks_used where used_at < now() - interval '1 hour';
  insert into public.enquiry_checks_used (challenge) values (c) on conflict do nothing;
  if not found then
    raise exception 'enquiry_check_used';
  end if;

  -- Status and admin note are never taken from the visitor. A repeat of an id that is already saved is the same
  -- enquiry sent again (its first answer was lost): it counts as saved and changes nothing.
  insert into public.enquiries (id, name, phone, package, travellers, preferred_month, message, language)
  values ((p_enquiry->>'id')::uuid, p_enquiry->>'name', p_enquiry->>'phone', p_enquiry->>'package',
          (p_enquiry->>'travellers')::int, p_enquiry->>'preferred_month', p_enquiry->>'message', p_enquiry->>'language')
  on conflict (id) do nothing;
end $$;

revoke all on function public.enquiry_challenge() from public;
revoke all on function public.submit_enquiry(jsonb, jsonb) from public;
grant execute on function public.enquiry_challenge() to anon, authenticated;
grant execute on function public.submit_enquiry(jsonb, jsonb) to anon, authenticated;

-- The secret is made here, inside the database, and never shown. Running this file again keeps it.
do $$
begin
  perform set_config('search_path', 'public, extensions', true);
  insert into public.enquiry_check_secret (secret) values (gen_random_bytes(32)) on conflict do nothing;
end $$;
