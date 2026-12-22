# Email alerts for new enquiries (2026-12-22): PREPARED, NOT APPLIED

Merging the code only updates the privacy page. The alerts start with the steps below, on the chosen Supabase project
(staging `zlanrsxriiufdhegxbwy`, production `fnkuzeheqyewmvuutoaw`).

1. Set the Edge Function secrets `GMAIL_USER` and `GMAIL_APP_PASSWORD` (a Google app password, not the normal password;
   the account needs 2-Step Verification). Type them in the Supabase dashboard only.
2. Apply `supabase/migrations/20261222_enquiry_alerts.sql`. Nothing is sent yet.
3. Deploy the Edge Function `enquiry-alert` (`index.ts`, `email.ts`) with JWT verification off; `index.ts` says why
   that is safe.
4. Switch on:
   `insert into public.enquiry_alert_settings (recipient, function_url) values ('<agency Gmail>', 'https://<project ref>.supabase.co/functions/v1/enquiry-alert');`
5. Send one test enquiry from the website. `select status, error from public.enquiry_alerts order by created_at desc limit 5;`
   should say `sent`, and the email should be in the inbox.

- Switch off: `delete from public.enquiry_alert_settings;`
- Remove completely: `supabase/rollback/20261222_rollback.sql`
- A row left on `waiting` means the function was never reached; `failed` has the reason in `error`. There is no
  automatic retry: the enquiry itself is always in the admin.
