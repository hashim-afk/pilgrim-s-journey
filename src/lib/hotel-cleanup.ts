/**
 * Decisions for Admin → Hotels photo clean-up and saving (I16 follow-up), kept free of network code so they can be
 * tested on their own.
 *
 * The clean-up "fence": before removing listed photo files of a hotel, the app makes a guarded no-op write to it
 * (cover set to the value just read, only if the hotel is still at the version just read). The database gives the
 * hotel a new version on every write, and every save is guarded by the version its form was opened from, so once the
 * fence has succeeded no save that is still on its way (an earlier, unanswered one) can be applied any more. The photo
 * list returned by the fence is therefore final, and only files it doesn't use are removed.
 * See supabase/tests/hotel_fence.test.sh for the concurrency cases.
 */
import { stillUnused } from "./hotel-files";

export type FenceResult =
  /** The fence succeeded: `images` is the hotel's photo list as of the fence (final for every older save). */
  | { state: "fenced"; images: unknown }
  /** A successful read found no hotel with this id. */
  | { state: "absent" }
  /** The fence could not be established: read or write failed or is uncertain (reason), or the hotel changed meanwhile (null). */
  | { state: "failed"; reason: string | null };

export type RetryPlan = {
  /** Remove these files now. */
  remove: string[];
  /** Used by the hotel: never remove, drop from the list. */
  inUse: string[];
  /** Keep listed: from a new hotel whose save outcome is still unknown (no hotel found yet). */
  waiting: string[];
  /** Keep listed: the fence could not be established. */
  keep: string[];
};

/**
 * What "Try again" may do with one hotel's listed files.
 * `uncertainInsert` = the listed files uploaded by a NEW hotel's save whose outcome is unknown: while no hotel with
 * that id exists, that save may still be applied later and use them, so a read that finds nothing proves nothing.
 * (Every other listed file belongs to an existing hotel; a missing hotel can't come back for those: a deleted hotel's
 * id is never reused, and an existing hotel's pending save is an update, which can't recreate it.)
 */
export function planRetry(
  paths: string[],
  uncertainInsert: string[],
  fence: FenceResult,
): RetryPlan {
  const all = [...new Set(paths)];
  if (fence.state === "failed") return { remove: [], inUse: [], waiting: [], keep: all };
  if (fence.state === "absent") {
    const pending = new Set(uncertainInsert);
    return {
      remove: all.filter((p) => !pending.has(p)),
      inUse: [],
      waiting: all.filter((p) => pending.has(p)),
      keep: [],
    };
  }
  const unused = new Set(stillUnused(all, { images: fence.images }));
  return {
    remove: all.filter((p) => unused.has(p)),
    inUse: all.filter((p) => !unused.has(p)),
    waiting: [],
    keep: [],
  };
}

/** Microseconds since 1970 of a PostgreSQL timestamptz as JSON text ("2026-10-20T13:57:39.353878+11:00"), or null. */
function micros(ts: string): bigint | null {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d(?::?\d\d)?)$/.exec(
    ts.trim(),
  );
  if (!m) return null;
  const zone =
    m[3] === "Z"
      ? "Z"
      : m[3]!.length === 3
        ? `${m[3]}:00`
        : m[3]!.replace(/^([+-]\d\d)(\d\d)$/, "$1:$2");
  const seconds = Date.parse(`${m[1]}${zone}`);
  if (Number.isNaN(seconds)) return null;
  return BigInt(seconds) * 1000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

/** Are these two versions (updated_at values) the same instant, to the microsecond? Unparsable: exact text only. */
export function sameVersion(a: string, b: string): boolean {
  if (a === b) return true;
  const x = micros(a);
  const y = micros(b);
  return x !== null && y !== null && x === y;
}

/** Which unique rule a duplicate-key error (23505) broke: the hotel's id, or "same name in the same city". */
export function duplicateKind(error: {
  message?: unknown;
  details?: unknown;
}): "id" | "listing" | "other" {
  const text = `${String(error.message ?? "")} ${String(error.details ?? "")}`;
  if (text.includes("site_hotels_pkey")) return "id";
  if (text.includes("site_hotels_name_city_key")) return "listing";
  return "other";
}
