/**
 * The enquiry form's "I'm not a robot" check, browser side (supabase/migrations/20261224_enquiry_check.sql).
 *
 * The database hands out a small sum; the browser works it out when the visitor ticks the box, and the answer goes
 * along with the enquiry. The database checks it, so sending enquiries without the form (or without the sum) fails.
 * No outside service or cookie is involved. An answer works once and for 30 minutes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Challenge = { salt: string; challenge: string; signature: string; max: number };
export type CheckAnswer = Omit<Challenge, "max"> & { number: number };
/** An answer and when it was made, so one that is about to run out is replaced instead of sent. */
export type TimedAnswer = { answer: CheckAnswer; at: number };

/** Well inside the database's 30 minutes. */
const USABLE_MS = 20 * 60_000;
const BATCH = 500;

export function stillUsable(a: TimedAnswer | null, now = Date.now()): a is TimedAnswer {
  return !!a && now - a.at < USABLE_MS;
}

/** Finds the number whose sha256(salt + number) is the challenge. Hashing runs outside the page's own thread. */
export async function solveChallenge(c: Challenge): Promise<CheckAnswer> {
  const { salt, challenge, signature } = c;
  const target = Uint8Array.from(challenge.match(/../g) ?? [], (h) => parseInt(h, 16));
  const enc = new TextEncoder();
  for (let from = 0; from <= c.max; from += BATCH) {
    const size = Math.min(BATCH, c.max - from + 1);
    const hashes = await Promise.all(
      Array.from({ length: size }, (_, i) =>
        crypto.subtle.digest("SHA-256", enc.encode(salt + (from + i))),
      ),
    );
    const hit = hashes.findIndex((h) => {
      const b = new Uint8Array(h);
      return target.length === b.length && b.every((x, i) => x === target[i]);
    });
    if (hit >= 0) return { salt, challenge, signature, number: from + hit };
  }
  throw new Error("The check has no answer");
}

export async function getCheckAnswer(sb: SupabaseClient): Promise<TimedAnswer> {
  const { data, error } = await sb.rpc("enquiry_challenge");
  if (error) throw new Error(error.message);
  return { answer: await solveChallenge(data as Challenge), at: Date.now() };
}
