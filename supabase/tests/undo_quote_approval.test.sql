-- Tests for migrations/20261012_undo_quote_approval.sql. Run with scripts/test-db.sh (throwaway local Postgres only).
\set ON_ERROR_STOP on
insert into admin_emails values ('admin@example.com');
insert into agencies (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Al-Noor');
insert into invoices (id, customer_name, items) values ('00000000-0000-0000-0000-0000000000c2', 'Farah', '[{"description":"Umrah","qty":1,"unit_price":500000}]');
insert into tickets (id, customer_name, invoice_id) values ('00000000-0000-0000-0000-0000000000c3', 'Farah', '00000000-0000-0000-0000-0000000000c2');
insert into package_quotes (id, quote_number, status, approved_at, agency_id, invoice_id, ticket_mode, ticket_id, approved_riyal) values
  ('00000000-0000-0000-0000-0000000000c4', 'KH-Q-2026-0009', 'approved', now(), '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2', 'ticket', '00000000-0000-0000-0000-0000000000c3', 75),
  ('00000000-0000-0000-0000-0000000000c5', 'KH-Q-2026-0010', 'draft', null, null, null, 'none', null, null);
insert into agency_bills (id, agency_id, source, quote_id, invoice_id, amount) values
  ('00000000-0000-0000-0000-0000000000c6', '00000000-0000-0000-0000-0000000000c1', 'package', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000c2', 300000);
insert into agency_payments (id, agency, agency_id, amount) values ('00000000-0000-0000-0000-0000000000c7', 'Al-Noor', '00000000-0000-0000-0000-0000000000c1', 100000);
insert into agency_payment_allocations (payment_id, bill_id, amount) values ('00000000-0000-0000-0000-0000000000c7', '00000000-0000-0000-0000-0000000000c6', 100000);

-- not an admin: refused, nothing changes
select set_config('request.jwt.claims', '{"email":"someone@example.com"}', false);
select t_assert(t_err($$select undo_quote_approval('00000000-0000-0000-0000-0000000000c4', true)$$) = 'not allowed', 'non-admins are refused');
select t_assert((select count(*) from agency_bills where quote_id = '00000000-0000-0000-0000-0000000000c4') = 1, 'refused call left the bill');

select set_config('request.jwt.claims', '{"email":"admin@example.com"}', false);
select t_assert(t_err($$select undo_quote_approval('00000000-0000-0000-0000-0000000000c5', false)$$) = 'This quote is not approved.', 'a draft quote is refused');

-- the second step fails -> the first step (deleting bills) is rolled back too
create function t_block() returns trigger language plpgsql as $$ begin raise exception 'simulated failure'; end; $$;
create trigger t_block before update on package_quotes for each row execute function t_block();
select t_assert(t_err($$select undo_quote_approval('00000000-0000-0000-0000-0000000000c4', true)$$) = 'simulated failure', 'a failure part-way is reported');
select t_assert((select count(*) from agency_bills where quote_id = '00000000-0000-0000-0000-0000000000c4') = 1, 'after a failure the amount owed is still there (all or nothing)');
select t_assert((select status from package_quotes where id = '00000000-0000-0000-0000-0000000000c4') = 'approved', 'after a failure the quote is still approved');
drop trigger t_block on package_quotes;

-- success
select undo_quote_approval('00000000-0000-0000-0000-0000000000c4', true);
select t_assert((select count(*) from agency_bills where quote_id = '00000000-0000-0000-0000-0000000000c4') = 0, 'amount owed for the package removed');
select t_assert((select count(*) from agency_payment_allocations) = 0, 'paid money no longer tied to the removed bill');
select t_assert((select count(*) from agency_payments where id = '00000000-0000-0000-0000-0000000000c7') = 1, 'the agency payment itself is kept (counts as an advance)');
select t_assert((select status = 'draft' and invoice_id is null and agency_id is null from package_quotes where id = '00000000-0000-0000-0000-0000000000c4'), 'quote back to draft');
select t_assert((select cancelled from invoices where id = '00000000-0000-0000-0000-0000000000c2'), 'invoice cancelled when asked');
select t_assert((select invoice_id is null from tickets where id = '00000000-0000-0000-0000-0000000000c3'), 'linked ticket released from the invoice');
