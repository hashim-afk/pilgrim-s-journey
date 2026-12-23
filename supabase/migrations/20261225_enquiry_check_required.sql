-- Spam check for the website's enquiry form, step 2 of 2: enquiries can only arrive through submit_enquiry().
--
-- Run it only once the website that uses submit_enquiry() is live (20261224_enquiry_check.sql comes first). Run
-- earlier, the old form could no longer save enquiries. Reading, changing and deleting as an admin is unaffected.
do $$
begin
  if to_regprocedure('public.submit_enquiry(jsonb, jsonb)') is null then
    raise exception 'STOP: public.submit_enquiry is missing. Apply 20261224_enquiry_check.sql first.';
  end if;
end $$;
drop policy if exists "Visitors can submit enquiries" on public.enquiries;
