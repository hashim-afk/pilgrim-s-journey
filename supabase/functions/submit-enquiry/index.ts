// Supabase Edge Function: saves an enquiry from the website's contact form, after checking its Cloudflare Turnstile
// captcha. Open to visitors, so deploy it with verify_jwt = false. Needs the secret TURNSTILE_SECRET_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { handle } from "./handler.ts";

const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<
  string,
  string
>;
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  secretKeys["default"] ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

Deno.serve((req) =>
  handle(req, {
    secret: Deno.env.get("TURNSTILE_SECRET_KEY"),
    fetch,
    insert: async (row) => {
      const { status, error } = await supabase.from("enquiries").insert(row);
      return { status, error };
    },
  }),
);
