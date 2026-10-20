/**
 * Was a failed database write DEFINITELY not applied, or is its outcome UNKNOWN?
 *
 * Only an answer from the database itself proves a write was rolled back: PostgREST passes PostgreSQL's 5-character
 * SQLSTATE error code through (e.g. 23505 unique violation, 23514 check, 42501 permission, P0001 raised by a rule).
 * Everything else is treated as UNKNOWN, because the write may still have been (or still be) applied:
 *  - no answer: the connection failed or timed out (supabase-js reports status 0), or the call threw;
 *  - an error with a status below 400, e.g. a 2xx whose body isn't valid JSON (supabase-js keeps the 2xx status and
 *    reports error = { message: <body> }): something answered "success";
 *  - 408 / 499 / 502 / 503 / 504, whatever their body says (a gateway or the client gave up waiting);
 *  - any other 5xx unless it carries a SQLSTATE: a code field from a gateway, a PostgREST "PGRST…" code, a numeric code
 *    or no code at all proves nothing;
 *  - 5xx SQLSTATEs of the classes where the database itself may not know whether the transaction committed:
 *    08 connection exception, 53 insufficient resources, 57 operator intervention (shutdown, crash, cancel),
 *    58 system error and XX internal error. Treating a few definite ones (e.g. 57014 statement cancelled) as unknown
 *    only costs a re-check, never data.
 * A refusal from 400 to 499 (other than 408 / 499) means the request was rejected before or by the database: not applied.
 */
export type WriteReply = { status?: number; error: { code?: unknown } | null };

const NO_ANSWER = new Set([0, 408, 499, 502, 503, 504]);
const SQLSTATE = /^[0-9A-Z]{5}$/;
const MAYBE_COMMITTED_CLASSES = new Set(["08", "53", "57", "58", "XX"]);

/** True when a failed write's outcome can't be known from its reply. A thrown error (no reply at all) is unknown too. */
export function writeOutcomeUnknown(reply: WriteReply | null): boolean {
  if (!reply) return true;
  if (!reply.error) return false;
  const status = reply.status;
  if (typeof status !== "number" || NO_ANSWER.has(status)) return true;
  // An error with a success (or redirect) status, e.g. a 2xx whose body isn't valid JSON: something answered
  // "success", so the write may have been applied.
  if (status < 400) return true;
  if (status < 500) return false;
  const code = reply.error.code;
  if (typeof code !== "string" || !SQLSTATE.test(code)) return true;
  return MAYBE_COMMITTED_CLASSES.has(code.slice(0, 2));
}
