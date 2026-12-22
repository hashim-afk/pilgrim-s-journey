-- Email the agency when a visitor sends an enquiry (asked for by the owner, 2026-12-22).
--
-- How: after an enquiry is inserted, a trigger notes an alert and asks the enquiry-alert Edge Function, through pg_net
-- (in the background, after the insert commits), to email it. Only the enquiry's id leaves the database that way.
--
-- An alert can never stop or slow an enquiry: any error in the trigger is turned into a warning and the enquiry is kept.
-- Nothing is sent until a row is added to enquiry_alert_settings; deleting that row switches alerts off again.
-- At most 30 alerts an hour, so a flood of junk enquiries can't use up the Gmail account's daily sending limit.
-- Every enquiry is still saved.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create table if not exists public.enquiry_alert_settings (
  only_row boolean primary key default true check (only_row),
  recipient text not null check (recipient ~ '^[^\s@<>(),;"]+@[^\s@<>(),;"]+\.[^\s@<>(),;"]{2,}$'),
  function_url text not null check (function_url ~ '^https://[a-z0-9]+\.supabase\.co/functions/v1/enquiry-alert$')
);

create table if not exists public.enquiry_alerts (
  enquiry_id uuid primary key references public.enquiries (id) on delete cascade,
  created_at timestamptz not null default now(),
  attempted_at timestamptz,
  status text not null default 'waiting' check (status in ('waiting', 'sent', 'failed', 'paused')),
  last_before_pause boolean not null default false,
  error text
);
create index if not exists enquiry_alerts_created_at on public.enquiry_alerts (created_at);

-- Only the Edge Function (service_role) uses these tables. No policies: visitors and signed-in users get nothing.
alter table public.enquiry_alert_settings enable row level security;
alter table public.enquiry_alerts enable row level security;
revoke all on public.enquiry_alert_settings, public.enquiry_alerts from anon, authenticated;
grant select on public.enquiry_alert_settings to service_role;
grant select, update on public.enquiry_alerts to service_role;

create or replace function public.enquiries_send_alert() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  hourly_limit constant int := 30;
  url text;
  recent int;
begin
  select s.function_url into url from public.enquiry_alert_settings s;
  if url is null then return null; end if;

  select count(*) into recent from public.enquiry_alerts a
   where a.created_at > now() - interval '1 hour' and a.status <> 'paused';
  if recent >= hourly_limit then
    insert into public.enquiry_alerts (enquiry_id, status) values (new.id, 'paused');
    return null;
  end if;

  insert into public.enquiry_alerts (enquiry_id, last_before_pause) values (new.id, recent = hourly_limit - 1);
  perform net.http_post(
    url := url,
    body := jsonb_build_object('enquiry_id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 20000
  );
  return null;
exception when others then
  raise warning 'enquiry alert not requested: %', sqlerrm;
  return null;
end $$;
revoke all on function public.enquiries_send_alert() from public, anon, authenticated;

drop trigger if exists enquiries_send_alert on public.enquiries;
create trigger enquiries_send_alert after insert on public.enquiries
  for each row execute function public.enquiries_send_alert();
