-- Tests for migrations/20261012_invoice_payment_guard.sql. Run with scripts/test-db.sh (throwaway local Postgres only).
\set ON_ERROR_STOP on
insert into public.invoices (id, customer_name, items) values
  ('00000000-0000-0000-0000-0000000000a1', 'Partial', '[{"description":"Umrah","qty":1,"unit_price":100000}]'),
  ('00000000-0000-0000-0000-0000000000a2', 'Other',   '[{"description":"Umrah","qty":2,"unit_price":50000}]');

-- partial, then exact balance
insert into public.invoice_payments (id, invoice_id, amount) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 40000);
select t_assert((select receipt_number like 'KH-RC-____-0001' from invoice_payments where id = '00000000-0000-0000-0000-0000000000b1'), 'receipt number still set on insert');
select t_assert(t_err($$insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000a1', 60000)$$) = '', 'paying the exact remaining balance is allowed');
-- over the balance
select t_assert(t_err($$insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000a1', 1)$$)
  = 'Payment cannot exceed the remaining balance of PKR 0.', 'a fully paid invoice refuses another payment');
select t_assert(t_err($$insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000a2', 100000.01)$$)
  = 'Payment cannot exceed the remaining balance of PKR 100,000.', 'an overpayment on a new invoice is refused with the balance');
select t_assert(t_err($$insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000a2', 0)$$) <> '', 'zero is refused');
select t_assert(t_err($$insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000a2', -5)$$) <> '', 'negative is refused');
select t_assert((select count(*) from invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000000a2') = 0, 'refused payments left nothing behind');

-- updates
select t_assert(t_err($$update invoice_payments set amount = 40001 where id = '00000000-0000-0000-0000-0000000000b1'$$) <> '', 'raising an existing payment past the total is refused');
select t_assert(t_err($$update invoice_payments set reference = 'slip 12' where id = '00000000-0000-0000-0000-0000000000b1'$$) = '', 'editing the reference of a payment on a paid invoice still works');
select t_assert(t_err($$update invoice_payments set amount = 30000 where id = '00000000-0000-0000-0000-0000000000b1'$$) = '', 'lowering a payment works');
update invoice_payments set invoice_id = '00000000-0000-0000-0000-0000000000a2' where id = '00000000-0000-0000-0000-0000000000b1';
select t_assert((select invoice_id = '00000000-0000-0000-0000-0000000000a1' from invoice_payments where id = '00000000-0000-0000-0000-0000000000b1'), 'a payment cannot be moved to another invoice');
select t_assert((select receipt_number like 'KH-RC-____-0001' from invoice_payments where id = '00000000-0000-0000-0000-0000000000b1'), 'receipt number never changes');

-- cancelled invoices
update invoices set cancelled = true where id = '00000000-0000-0000-0000-0000000000a2';
select t_assert(t_err($$insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000a2', 1000)$$)
  = 'This invoice is cancelled. Restore it before recording a payment.', 'a cancelled invoice refuses payments');
update invoices set cancelled = false where id = '00000000-0000-0000-0000-0000000000a2';
select t_assert(t_err($$insert into invoice_payments (invoice_id, amount) values ('00000000-0000-0000-0000-0000000000a2', 1000)$$) = '', 'restored invoice accepts payments again');

-- invoice total can't drop below what was paid (a1 now has 30000 + 60000 = 90000 paid)
select t_assert(t_err($$update invoices set discount = 20000 where id = '00000000-0000-0000-0000-0000000000a1'$$)
  = 'The new invoice total (PKR 80,000) is less than the PKR 90,000 the customer has already paid. Edit or delete payments first.', 'total below paid is refused');
select t_assert(t_err($$update invoices set discount = 10000 where id = '00000000-0000-0000-0000-0000000000a1'$$) = '', 'total equal to paid is allowed');
select t_assert(t_err($$update invoices set notes = 'x', cancelled = true where id = '00000000-0000-0000-0000-0000000000a1'$$) = '', 'cancelling a paid invoice still works');
select t_assert((select total from invoices where id = '00000000-0000-0000-0000-0000000000a1') = 90000, 'invoice total still worked out by the existing trigger');
