-- Undoes migrations/20261224_enquiry_captcha_required.sql: visitors can insert enquiries directly again, exactly as
-- before. Every enquiry is kept. Use it together with going back to a website version without the captcha.
drop policy if exists "Visitors can submit enquiries" on public.enquiries;
create policy "Visitors can submit enquiries" on public.enquiries
  for insert to anon, authenticated
  with check (status = 'new' and admin_note is null);
