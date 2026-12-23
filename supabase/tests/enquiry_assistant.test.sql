-- Tests for migrations/20261223_enquiry_assistant.sql. Run with scripts/test-db.sh (throwaway local Postgres only).
\set ON_ERROR_STOP on
insert into admin_emails values ('admin@example.com');
insert into enquiries (id, name, phone) values ('00000000-0000-0000-0000-0000000000e1', 'Ali', '0300');
insert into assistant_conversations (id, channel, contact_id, enquiry_id) values ('00000000-0000-0000-0000-0000000000f1', 'whatsapp', '92300', '00000000-0000-0000-0000-0000000000e1');
insert into assistant_messages (conversation_id, role, body, external_id) values ('00000000-0000-0000-0000-0000000000f1', 'customer', 'Salam', 'w1');
grant usage on schema public, auth to anon, authenticated;

select t_assert((select not enabled from assistant_settings), 'the assistant starts switched off');
select t_assert(t_err($$insert into assistant_messages (conversation_id, role, body, external_id) values ('00000000-0000-0000-0000-0000000000f1', 'customer', 'Salam', 'w1')$$) like '%duplicate key%', 'the same message is stored once');
select t_assert(t_err($$insert into assistant_conversations (channel, contact_id) values ('whatsapp', '92300')$$) like '%duplicate key%', 'one chat per customer and channel');
select t_assert(t_err($$insert into assistant_settings (id) values (2)$$) is not null, 'only one settings row');

set role anon;
select t_assert(t_err('select 1 from assistant_messages') like '%permission denied%', 'visitors cannot read chats');
select t_assert(t_err('update assistant_settings set enabled = true') like '%permission denied%', 'visitors cannot switch it on');
reset role;

select set_config('request.jwt.claims', '{"email":"someone@example.com"}', false);
set role authenticated;
select t_assert((select count(*) from assistant_messages) = 0, 'a signed-in person who is not an admin sees no chats');
update assistant_settings set enabled = true;
reset role;
select t_assert((select not enabled from assistant_settings), 'a signed-in person who is not an admin cannot switch it on');

select set_config('request.jwt.claims', '{"email":"admin@example.com"}', false);
set role authenticated;
select t_assert((select count(*) from assistant_messages) = 1, 'an admin reads chats');
update assistant_settings set enabled = true;
update assistant_conversations set status = 'human';
select t_assert(t_err($$update assistant_conversations set contact_id = 'x'$$) like '%permission denied%', 'an admin cannot change who a chat belongs to');
reset role;
select t_assert((select enabled from assistant_settings) and (select status = 'human' from assistant_conversations), 'an admin switches it on and takes over a chat');

delete from enquiries;
select t_assert((select enquiry_id is null from assistant_conversations), 'deleting the enquiry keeps the chat');
