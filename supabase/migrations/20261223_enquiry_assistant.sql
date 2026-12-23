-- Enquiry assistant: chats from WhatsApp, Facebook and Instagram, and the switch that turns it on.
-- Adds three tables and changes nothing that exists. The assistant starts switched OFF.
-- Only the website's server writes chats (with the secret key, which bypasses row-level security).
-- Admins read them, switch the assistant on or off, and choose who answers a chat. Visitors can do neither.
-- Safe to run more than once. Undo: supabase/rollback/20261223_enquiry_assistant_rollback.sql

create table if not exists public.assistant_settings (
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default false,
  channels text[] not null default array['whatsapp', 'messenger', 'instagram']
    check (channels <@ array['whatsapp', 'messenger', 'instagram']),
  updated_at timestamptz not null default now()
);
insert into public.assistant_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  channel text not null check (channel in ('whatsapp', 'messenger', 'instagram')),
  contact_id text not null check (char_length(contact_id) between 1 and 200),
  contact_name text,
  phone text,
  status text not null default 'assistant' check (status in ('assistant', 'human')),
  handover_reason text,
  handed_over_at timestamptz,
  lead jsonb not null default '{}',
  summary text,
  enquiry_id uuid references public.enquiries (id) on delete set null,
  busy_until timestamptz,
  last_message_at timestamptz not null default now(),
  unique (channel, contact_id)
);
create index if not exists assistant_conversations_recent on public.assistant_conversations (last_message_at desc);
create index if not exists assistant_conversations_enquiry on public.assistant_conversations (enquiry_id);

create table if not exists public.assistant_messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  conversation_id uuid not null references public.assistant_conversations (id) on delete cascade,
  role text not null check (role in ('customer', 'assistant', 'staff')),
  kind text not null default 'text' check (kind in ('text', 'voice', 'file')),
  body text not null,
  external_id text unique
);
create index if not exists assistant_messages_chat on public.assistant_messages (conversation_id, id);

alter table public.assistant_settings enable row level security;
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;

revoke all on public.assistant_settings, public.assistant_conversations, public.assistant_messages from anon, authenticated;
grant select on public.assistant_settings, public.assistant_conversations, public.assistant_messages to authenticated;
grant update (enabled, channels, updated_at) on public.assistant_settings to authenticated;
grant update (status, handover_reason) on public.assistant_conversations to authenticated;
grant all on public.assistant_settings, public.assistant_conversations, public.assistant_messages to service_role;

drop policy if exists "admins read assistant settings" on public.assistant_settings;
create policy "admins read assistant settings" on public.assistant_settings for select to authenticated using (public.is_admin());
drop policy if exists "admins change assistant settings" on public.assistant_settings;
create policy "admins change assistant settings" on public.assistant_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read assistant chats" on public.assistant_conversations;
create policy "admins read assistant chats" on public.assistant_conversations for select to authenticated using (public.is_admin());
drop policy if exists "admins choose who answers" on public.assistant_conversations;
create policy "admins choose who answers" on public.assistant_conversations for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read assistant messages" on public.assistant_messages;
create policy "admins read assistant messages" on public.assistant_messages for select to authenticated using (public.is_admin());
