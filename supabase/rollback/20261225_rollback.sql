-- Undoes migrations/20261225_enquiry_check_required.sql: visitors can insert enquiries directly again, exactly as
-- before. Every enquiry is kept. Step 1 (20261224) can stay in place; it does nothing by itself.
drop policy if exists "Visitors can submit enquiries" on public.enquiries;
create policy "Visitors can submit enquiries" on public.enquiries
  for insert to anon, authenticated
  with check (status = 'new' and admin_note is null);
