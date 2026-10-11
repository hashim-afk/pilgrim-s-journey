-- Tests for record_invoice_payment() in migrations/20261012_invoice_payment_guard.sql (single-session cases).
-- Concurrency is tested in concurrency.test.sh. Run with scripts/test-db.sh (throwaway local Postgres only).
\set ON_ERROR_STOP on
insert into admin_emails values ('admin@example.com');
select set_config('request.jwt.claims', '{"email":"admin@example.com"}', false);
insert into invoices (id, customer_name, items) values
  ('00000000-0000-0000-0000-0000000000e1', 'Rpc', '[{"description":"Umrah","qty":1,"unit_price":100000}]'),
  ('00000000-0000-0000-0000-0000000000e2', 'Other', '[{"description":"Umrah","qty":1,"unit_price":50000}]');

-- a normal payment
select t_assert((select receipt_number like 'KH-RC-%' from record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 40000, '2026-10-12', 'bank', 'slip 1', '11111111-1111-1111-1111-111111111111')), 'records a payment and returns it with a receipt number');
-- the same request again (double click / retry): same payment back, nothing new saved
select t_assert((select r.id = p.id and r.receipt_number = p.receipt_number
                 from record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 40000, '2026-10-12', 'bank', 'slip 1', '11111111-1111-1111-1111-111111111111') r,
                      invoice_payments p where p.request_id = '11111111-1111-1111-1111-111111111111'), 'a repeated request returns the payment already saved');
select t_assert((select count(*) from invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000000e1') = 1, 'a repeated request saves nothing new');
-- the same request id can't be used for a different payment
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 1000, null, 'cash', '', '11111111-1111-1111-1111-111111111111')$$)
  = 'This payment request was already used for a different payment.', 'a request id reused with another amount is refused');
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e2', 40000, null, 'cash', '', '11111111-1111-1111-1111-111111111111')$$)
  = 'This payment request was already used for a different payment.', 'a request id reused on another invoice is refused');
-- Review finding (2026-10-12): an old request id must not swallow a genuine new instalment of the same amount.
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 40000, '2026-11-01', 'bank', 'slip 1', '11111111-1111-1111-1111-111111111111')$$)
  = 'This payment request was already used for a different payment.', 'same id + same amount but a different date is refused (not reported as saved)');
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 40000, '2026-10-12', 'cash', 'slip 1', '11111111-1111-1111-1111-111111111111')$$)
  = 'This payment request was already used for a different payment.', 'same id + same amount but a different method is refused');
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 40000, '2026-10-12', 'bank', 'slip 2', '11111111-1111-1111-1111-111111111111')$$)
  = 'This payment request was already used for a different payment.', 'same id + same amount but a different reference is refused');
select t_assert((select count(*) from invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000000e1') = 1, 'refused look-alike requests saved nothing');
-- the second instalment, with its own request id, is recorded: two payments of the same amount both exist
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 40000, '2026-11-01', 'bank', 'slip 1', '88888888-8888-8888-8888-888888888888')$$) = '', 'a second instalment of the same amount with a new request id is saved');
select t_assert((select count(*) = 2 and sum(amount) = 80000 from invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000000e1'), 'both instalments are recorded');
-- balance and cancelled rules apply through the function too
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 20000.01, null, 'cash', '', '22222222-2222-2222-2222-222222222222')$$)
  = 'Payment cannot exceed the remaining balance of PKR 20,000.', 'over the balance is refused');
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e1', 20000, null, 'cash', '', '22222222-2222-2222-2222-222222222222')$$) = '', 'the refused request id can then be used for a valid amount (nothing was half-saved)');
update invoices set cancelled = true where id = '00000000-0000-0000-0000-0000000000e2';
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e2', 100, null, 'cash', '', '33333333-3333-3333-3333-333333333333')$$)
  = 'This invoice is cancelled. Restore it before recording a payment.', 'cancelled invoice refused');
update invoices set cancelled = false where id = '00000000-0000-0000-0000-0000000000e2';
-- rollback: a failure part-way leaves nothing behind
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e2', 100, null, 'bitcoin', '', '44444444-4444-4444-4444-444444444444')$$) <> '', 'an invalid method is refused');
select t_assert((select count(*) from invoice_payments where request_id = '44444444-4444-4444-4444-444444444444') = 0, 'the failed call saved nothing');
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e2', 100, null, 'cash', '', '44444444-4444-4444-4444-444444444444')$$) = '', 'and the same request can be retried successfully');
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e2', 100, null, 'cash', '', null)$$) = 'Missing request id.', 'a request id is required');
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000ff', 100, null, 'cash', '', '55555555-5555-5555-5555-555555555555')$$) = 'Invoice not found.', 'unknown invoice refused');
-- request id can't be changed afterwards
update invoice_payments set request_id = gen_random_uuid() where request_id = '44444444-4444-4444-4444-444444444444';
select t_assert((select count(*) from invoice_payments where request_id = '44444444-4444-4444-4444-444444444444') = 1, 'a payment keeps its request id');
-- not an admin
select set_config('request.jwt.claims', '{"email":"someone@example.com"}', false);
select t_assert(t_err($$select record_invoice_payment('00000000-0000-0000-0000-0000000000e2', 100, null, 'cash', '', '66666666-6666-6666-6666-666666666666')$$) = 'not allowed', 'non-admins are refused');
-- old rows without a request id are untouched and many can exist
insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000e2', 10), ('00000000-0000-0000-0000-0000000000e2', 10);
select t_assert((select count(*) from invoice_payments where request_id is null) = 2, 'payments saved the old way (no request id) still work');
