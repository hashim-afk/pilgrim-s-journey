/**
 * What submit-enquiry does, kept apart from index.ts so it can be tested without Supabase or Cloudflare
 * (src/lib/submit-enquiry-function.test.ts).
 *
 * Answers like the database would: 201 saved, or an error body { code, message } with its status, so the form can
 * tell "refused" from "not confirmed" (src/lib/write-outcome.ts).
 */
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const refuse = (status: number, code: string, message: string) =>
  new Response(JSON.stringify({ code, message }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

/** The only columns a visitor may fill. Status and admin note always keep the database's own defaults. */
const FIELDS = [
  "id",
  "name",
  "phone",
  "package",
  "travellers",
  "preferred_month",
  "message",
  "language",
];

type Row = Record<string, unknown>;
export type Deps = {
  /** Cloudflare Turnstile secret key; undefined until it is saved in Supabase. */
  secret: string | undefined;
  fetch: typeof fetch;
  insert: (
    row: Row,
  ) => Promise<{ status: number; error: { code?: string; message: string } | null }>;
};

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return refuse(405, "method_not_allowed", "Use POST");
  if (!deps.secret) return refuse(500, "not_configured", "TURNSTILE_SECRET_KEY is not set");

  let body: { token?: unknown; enquiry?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return refuse(400, "bad_request", "Not JSON");
  }
  const { token, enquiry } = body ?? {};
  if (!enquiry || typeof enquiry !== "object") return refuse(400, "bad_request", "No enquiry");
  // Cloudflare's tokens are at most 2,048 characters.
  if (typeof token !== "string" || !token || token.length > 2048)
    return refuse(403, "captcha_failed", "No captcha answer");

  let passed: boolean;
  try {
    const res = await deps.fetch(SITEVERIFY, {
      method: "POST",
      body: new URLSearchParams({ secret: deps.secret, response: token }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    passed = result.success === true;
    if (!passed) console.error("captcha refused", result["error-codes"]);
  } catch (e) {
    console.error("captcha check unavailable", e);
    return refuse(503, "captcha_unavailable", "Cloudflare did not answer");
  }
  if (!passed) return refuse(403, "captcha_failed", "Captcha not accepted");

  const given = enquiry as Row;
  const { status, error } = await deps.insert(
    Object.fromEntries(FIELDS.filter((f) => f in given).map((f) => [f, given[f]])),
  );
  if (error) return refuse(status >= 400 ? status : 500, error.code ?? "", error.message);
  return new Response(null, { status: 201, headers: cors });
}
