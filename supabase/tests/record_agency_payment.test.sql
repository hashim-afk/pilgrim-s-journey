-- Tests for migrations/20261014_agency_payment_atomic.sql. Run with scripts/test-db.sh (throwaway local Postgres only).
\set ON_ERROR_STOP on
insert into admin_emails values ('admin@example.com');
select set_config('request.jwt.claims', '{"email":"admin@example.com"}', false);

-- Fabricated data: two agencies, three bills for Al-Noor (one linked to a cancelled invoice), one for another agency.
insert into agencies (id, name, contact, phone, email, address) values
  ('00000000-0000-0000-0000-00000000a001', 'Al-Noor', 'Mr. Test', '0321-0000001', 'agency-test@example.com', 'Test Road'),
  ('00000000-0000-0000-0000-00000000a002', 'Other Agency', '', '', '', '');
insert into invoices (id, customer_name, items, cancelled) values
  ('00000000-0000-0000-0000-00000000b001', 'Open booking', '[{"description":"Umrah","qty":1,"unit_price":900000}]', false),
  ('00000000-0000-0000-0000-00000000b002', 'Cancelled booking', '[{"description":"Umrah","qty":1,"unit_price":500000}]', true);
insert into agency_bills (id, agency_id, source, invoice_id, bill_date, description, amount) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000a001', 'manual', '00000000-0000-0000-0000-00000000b001', '2026-10-01', 'Hotels Makkah', 100000),
  ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-00000000a001', 'manual', '00000000-0000-0000-0000-00000000b001', '2026-10-02', 'Visa', 50000),
  ('00000000-0000-0000-0000-00000000c003', '00000000-0000-0000-0000-00000000a001', 'manual', '00000000-0000-0000-0000-00000000b002', '2026-10-03', 'Hotels (cancelled booking)', 80000),
  ('00000000-0000-0000-0000-00000000c004', '00000000-0000-0000-0000-00000000a002', 'manual', null, '2026-10-03', 'Other agency bill', 70000),
  ('00000000-0000-0000-0000-00000000c005', '00000000-0000-0000-0000-00000000a001', 'manual', null, '2026-10-04', 'Transport', 50000);
-- An older payment (before this migration's rules): 30,000 with nothing allocated.
insert into agency_payments (id, agency, agency_id, amount) values ('00000000-0000-0000-0000-00000000d001', 'Al-Noor', '00000000-0000-0000-0000-00000000a001', 30000);
create temp table old_rows as select id, voucher_number, amount, explicit_allocation, request_id from agency_payments;

create function t_lines(variadic x text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('bill_id', split_part(v, ':', 1), 'amount', split_part(v, ':', 2)::numeric)), '[]') from unnest(x) v $$;
create function t_pay(amount numeric, lines jsonb, req uuid, method text default 'bank', agency uuid default '00000000-0000-0000-0000-00000000a001') returns jsonb
  language sql as $$ select record_agency_payment(agency, '2026-10-13', amount, method, 'REF', '', 'test', lines, req) $$;
create function t_vouchers() returns bigint language sql as $$ select last_value from voucher_number_seq $$;
create temp table seq0 as select t_vouchers() v;

-- ---------------------------------------------------------------- partial payment against one selected bill
select t_assert((t_pay(40000, t_lines('00000000-0000-0000-0000-00000000c001:40000'), '11111111-0000-0000-0000-000000000001') ->> 'allocated')::numeric = 40000,
  'partial payment: 40,000 against the 100,000 hotel bill');
select t_assert((select explicit_allocation and request_id = '11111111-0000-0000-0000-000000000001' and voucher_number like 'KH-PV-2026-%'
                   and agency_contact = 'Mr. Test' and agency_email = 'agency-test@example.com' and invoice_id = '00000000-0000-0000-0000-00000000b001'
                 from agency_payments where request_id = '11111111-0000-0000-0000-000000000001'),
  'saved as an explicit payment with voucher number, agency details from the database and its booking');
select t_assert((select 100000 - sum(amount) from agency_payment_allocations where bill_id = '00000000-0000-0000-0000-00000000c001') = 60000,
  'the hotel bill has 60,000 left');

-- ---------------------------------------------------------------- split over two bills plus an advance
select t_pay(100000, t_lines('00000000-0000-0000-0000-00000000c001:20000', '00000000-0000-0000-0000-00000000c002:50000'), '11111111-0000-0000-0000-000000000002');
select t_assert((select count(*) from agency_payment_allocations a join agency_payments p on p.id = a.payment_id
                 where p.request_id = '11111111-0000-0000-0000-000000000002') = 2, 'split payment: two allocations saved together');
select t_assert((select p.amount - sum(a.amount) from agency_payments p join agency_payment_allocations a on a.payment_id = p.id
                 where p.request_id = '11111111-0000-0000-0000-000000000002' group by p.amount) = 30000,
  'the remaining 30,000 is an unallocated advance (not given to any bill)');
select t_assert((select invoice_id = '00000000-0000-0000-0000-00000000b001' from agency_payments where request_id = '11111111-0000-0000-0000-000000000002'),
  'both bills on one booking: the payment is linked to that booking');

-- ---------------------------------------------------------------- an advance with no bill at all
select t_pay(25000, '[]', '11111111-0000-0000-0000-000000000003');
select t_assert((select explicit_allocation and invoice_id is null and not exists (select 1 from agency_payment_allocations where payment_id = p.id)
                 from agency_payments p where request_id = '11111111-0000-0000-0000-000000000003'), 'an advance only: saved, nothing allocated');

-- ---------------------------------------------------------------- a bill linked to a cancelled invoice stays payable
select t_pay(80000, t_lines('00000000-0000-0000-0000-00000000c003:80000'), '11111111-0000-0000-0000-000000000004');
select t_assert((select sum(amount) from agency_payment_allocations where bill_id = '00000000-0000-0000-0000-00000000c003') = 80000,
  'a bill whose customer invoice is cancelled can still be paid (the agency is still owed)');

-- ---------------------------------------------------------------- refusals save nothing and use no voucher number
create temp table seq1 as select t_vouchers() v;
create temp table counts1 as select (select count(*) from agency_payments) p, (select count(*) from agency_payment_allocations) a;
select t_assert(t_err($$select t_pay(50000, t_lines('00000000-0000-0000-0000-00000000c001:50000'), '22222222-0000-0000-0000-000000000001')$$)
  = 'That is more than is left to pay on "Hotels Makkah" (PKR 40,000 left).', 'more than a bill has left: refused with the amount left');
select t_assert(t_err($$select t_pay(10000, t_lines('00000000-0000-0000-0000-00000000c001:20000'), '22222222-0000-0000-0000-000000000002')$$)
  = 'The amounts for the bills add up to more than the payment.', 'allocations over the payment: refused');
select t_assert(t_err($$select t_pay(10000, t_lines('00000000-0000-0000-0000-00000000c004:10000'), '22222222-0000-0000-0000-000000000003')$$)
  = 'One of the bills does not belong to this agency.', 'another agency''s bill: refused');
select t_assert(t_err($$select t_pay(10000, t_lines('00000000-0000-0000-0000-00000000c002:1'), '22222222-0000-0000-0000-000000000004')$$)
  = 'That is more than is left to pay on "Visa" (PKR 0 left).', 'a fully paid bill: refused');
select t_assert(t_err($$select t_pay(20000, t_lines('00000000-0000-0000-0000-00000000c001:5000', '00000000-0000-0000-0000-00000000c001:5000'), '22222222-0000-0000-0000-000000000005')$$)
  = 'The same bill is listed twice.', 'the same bill twice in one payment: refused');
select t_assert(t_err($$select t_pay(0, '[]', '22222222-0000-0000-0000-000000000006')$$) = 'Enter an amount more than zero.', 'zero amount: refused');
select t_assert(t_err($$select t_pay(-5, '[]', '22222222-0000-0000-0000-000000000007')$$) = 'Enter an amount more than zero.', 'negative amount: refused');
select t_assert(t_err($$select t_pay(10.555, '[]', '22222222-0000-0000-0000-000000000008')$$) = 'Enter an amount more than zero.', 'more than 2 decimals: refused');
select t_assert(t_err($$select t_pay(10000, t_lines('00000000-0000-0000-0000-00000000c001:0'), '22222222-0000-0000-0000-000000000009')$$)
  = 'Each amount for a bill must be more than zero.', 'a zero line: refused');
select t_assert(t_err($$select t_pay(10000, '[{"bill_id":"not-a-uuid","amount":5}]', '22222222-0000-0000-0000-00000000000a')$$)
  = 'Each bill needs an amount in rupees (up to 2 decimals).', 'a malformed line: refused');
select t_assert(t_err($$select record_agency_payment('00000000-0000-0000-0000-0000000000ff', null, 100, 'bank', '', '', '', '[]', gen_random_uuid())$$)
  = 'Agency not found.', 'unknown agency: refused');
select t_assert(t_err($$select record_agency_payment('00000000-0000-0000-0000-00000000a001', null, 100, 'bank', '', '', '', '[]', null)$$)
  = 'Missing request id.', 'missing request id: refused');
select t_assert((select count(*) from agency_payments) = (select p from counts1) and (select count(*) from agency_payment_allocations) = (select a from counts1),
  'every refused payment saved nothing (no orphan payment, no allocation)');
select t_assert(t_vouchers() = (select v from seq1), 'and used up no voucher number');

-- ---------------------------------------------------------------- retries
select t_assert((t_pay(40000, t_lines('00000000-0000-0000-0000-00000000c001:40000'), '11111111-0000-0000-0000-000000000001') ->> 'repeat')::boolean,
  'the same request again: reported as the earlier payment');
select t_assert((select count(*) from agency_payments where request_id = '11111111-0000-0000-0000-000000000001') = 1
  and (select count(*) from agency_payments) = (select p from counts1) and t_vouchers() = (select v from seq1),
  'the retry saved nothing new (same voucher number, no new allocation)');
select t_assert(t_err($$select t_pay(40000, t_lines('00000000-0000-0000-0000-00000000c001:40000'), '11111111-0000-0000-0000-000000000001', 'cash')$$)
  = 'This payment request was already used for a different payment.', 'same request id, different method: refused');
select t_assert(t_err($$select t_pay(40000, t_lines('00000000-0000-0000-0000-00000000c001:30000'), '11111111-0000-0000-0000-000000000001')$$)
  = 'This payment request was already used for a different payment.', 'same request id, different allocation: refused');
select t_assert(t_err($$select t_pay(40000, '[]', '11111111-0000-0000-0000-000000000001')$$)
  = 'This payment request was already used for a different payment.', 'same request id, allocation dropped: refused');

-- ---------------------------------------------------------------- allocating an advance later
select t_assert((allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'),
                  t_lines('00000000-0000-0000-0000-00000000c001:15000'), '33333333-0000-0000-0000-000000000001') ->> 'advance_left')::numeric = 10000,
  'part of an advance allocated later: 15,000 to the hotel bill, 10,000 advance left');
select t_assert((allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'),
                  t_lines('00000000-0000-0000-0000-00000000c001:15000'), '33333333-0000-0000-0000-000000000001') ->> 'repeat')::boolean
  and (select count(*) from agency_payment_allocations where request_id = '33333333-0000-0000-0000-000000000001') = 1,
  'the same allocation request again: nothing added');
select t_assert(t_err($$select allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'),
                  t_lines('00000000-0000-0000-0000-00000000c001:5000'), '33333333-0000-0000-0000-000000000001')$$)
  = 'This payment request was already used for a different payment.', 'same allocation request id, different amount: refused');
select t_assert(t_err($$select allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'),
                  t_lines('00000000-0000-0000-0000-00000000c005:15000'), '33333333-0000-0000-0000-000000000002')$$)
  = 'That is more than the advance left on this payment (PKR 10,000).', 'more than the advance left: refused');
select t_assert(t_err($$select allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'),
                  t_lines('00000000-0000-0000-0000-00000000c001:1000'), '33333333-0000-0000-0000-000000000003')$$)
  = 'Part of this payment already pays "Hotels Makkah". Choose a different bill.', 'the same payment on the same bill twice: refused (history kept, no overwrite)');
select t_assert(t_err($$select allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'),
                  t_lines('00000000-0000-0000-0000-00000000c004:1000'), '33333333-0000-0000-0000-000000000004')$$)
  = 'One of the bills does not belong to this agency.', 'advance to another agency''s bill: refused');
select t_assert(t_err($$select allocate_agency_advance('00000000-0000-0000-0000-00000000d001', t_lines('00000000-0000-0000-0000-00000000c001:1000'), '33333333-0000-0000-0000-000000000005')$$)
  = 'Older payments can''t be allocated here: their unallocated part already counts against the oldest bills.', 'an older payment can''t be allocated (its behaviour is kept)');
select t_assert(t_err($$select allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'), '[]', '33333333-0000-0000-0000-000000000006')$$)
  = 'Choose at least one bill.', 'an empty allocation: refused');

-- ---------------------------------------------------------------- access
select set_config('request.jwt.claims', '{"email":"someone@example.com"}', false);
select t_assert(t_err($$select t_pay(1000, '[]', gen_random_uuid())$$) = 'not allowed', 'non-admins can''t record a payment');
select t_assert(t_err($$select allocate_agency_advance((select id from agency_payments where request_id = '11111111-0000-0000-0000-000000000003'), '[]', gen_random_uuid())$$) = 'not allowed',
  'non-admins can''t allocate');
select set_config('request.jwt.claims', '{"email":"admin@example.com"}', false);
select t_assert(not has_function_privilege('anon', 'record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)', 'execute')
  and not has_function_privilege('anon', 'allocate_agency_advance(uuid, jsonb, uuid)', 'execute')
  and not has_function_privilege('anon', 'agency_allocation_lines_check(uuid, uuid, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'record_agency_payment(uuid, date, numeric, text, text, text, text, jsonb, uuid)', 'execute'),
  'visitors (anon) can''t call any of the new functions; signed-in users can (admin checked inside)');

-- ---------------------------------------------------------------- older data untouched
select t_assert(not exists (select 1 from old_rows o join agency_payments p using (id)
                            where p.voucher_number <> o.voucher_number or p.amount <> o.amount or p.explicit_allocation or p.request_id is not null),
  'the older payment is unchanged (not explicit, no request id, same voucher and amount)');
select t_assert((select count(distinct voucher_number) = count(*) from agency_payments), 'every payment has its own voucher number');
