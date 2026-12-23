-- Enquiries can only arrive through the submit-enquiry function, which checks the captcha first.
--
-- Why: visitors could insert into public.enquiries directly with the site's public key, so a script could fill the
-- admin's enquiry list without opening the website. A captcha on the page alone would not stop that.
--
-- RELEASE ORDER: only once the submit-enquiry function is deployed AND the website that uses it is live and has saved
-- a test enquiry. Run earlier, the old form could no longer save enquiries.
-- The function uses the secret key, which row-level security doesn't limit. Admins are unaffected.
-- Undo: supabase/rollback/20261224_rollback.sql
drop policy if exists "Visitors can submit enquiries" on public.enquiries;
