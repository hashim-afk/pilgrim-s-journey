-- Removes the enquiry assistant's tables and every chat stored in them. Enquiries it created are kept.
drop table if exists public.assistant_messages;
drop table if exists public.assistant_conversations;
drop table if exists public.assistant_settings;
