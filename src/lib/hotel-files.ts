/**
 * Safe clean-up of Admin → Hotels photo files (I16).
 *
 * Hotel photos live in the shared public "gallery" bucket, next to Gallery pictures, package posters and the Hotels
 * page's own opening photo (hotels/page/…). These helpers make sure a hotel clean-up can only ever touch files in
 * that hotel's own folder, hotels/<hotel id>/<file>, and that a removal is judged by what storage says it actually
 * removed – never by the absence of an error (storage can answer "OK" and remove nothing, e.g. without permission).
 */

/** Hotel ids are UUIDs in the database; letters, digits and dashes only. "page" is the Hotels page's own folder. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
/** One file name directly inside the folder: no sub-folders, no "." / ".." tricks, no back-slashes. */
const SAFE_FILE = /^(?!\.{1,2}$)[^/\\]{1,200}$/;

/** True only for a file directly inside this hotel's own folder: hotels/<hotelId>/<file>. */
export function isOwnedHotelPhotoPath(path: string, hotelId: string): boolean {
  if (!SAFE_ID.test(hotelId) || hotelId.toLowerCase() === "page") return false;
  const prefix = `hotels/${hotelId}/`;
  if (!path.startsWith(prefix)) return false;
  return SAFE_FILE.test(path.slice(prefix.length));
}

/** Splits paths into the ones this hotel owns (may be removed) and everything else (never removed). */
export function splitOwned(
  hotelId: string,
  paths: string[],
): { owned: string[]; refused: string[] } {
  const owned: string[] = [];
  const refused: string[] = [];
  for (const p of new Set(paths)) (isOwnedHotelPhotoPath(p, hotelId) ? owned : refused).push(p);
  return { owned, refused };
}

export type RemovalOutcome = {
  /** Files storage confirmed it removed. */
  removed: string[];
  /** Files asked for but not confirmed removed (still there, or unknown). */
  remaining: string[];
  /** Storage's error message, if it reported one. */
  error: string | null;
};

/**
 * What a storage removal really did. `returned` is storage's answer (the list of removed objects); anything asked
 * for that isn't in it counts as still there. With an error, nothing counts as removed.
 */
export function evaluateRemoval(
  requested: string[],
  returned: unknown,
  error: string | null,
): RemovalOutcome {
  if (error) return { removed: [], remaining: [...requested], error };
  const names = new Set(
    (Array.isArray(returned) ? returned : []).flatMap((o) =>
      o && typeof o === "object" && typeof (o as { name?: unknown }).name === "string"
        ? [(o as { name: string }).name]
        : [],
    ),
  );
  return {
    removed: requested.filter((p) => names.has(p)),
    remaining: requested.filter((p) => !names.has(p)),
    error: null,
  };
}

/**
 * Of these paths, the ones the hotel's CURRENT record doesn't use. `row` is the hotel as stored now, or null when
 * it no longer exists. A file the record uses (again) is never a clean-up candidate.
 */
export function stillUnused(paths: string[], row: { images?: unknown } | null): string[] {
  if (!row) return [...paths];
  const used = new Set(
    (Array.isArray(row.images) ? row.images : []).flatMap((i) =>
      i && typeof i === "object" && typeof (i as { path?: unknown }).path === "string"
        ? [(i as { path: string }).path]
        : [],
    ),
  );
  return paths.filter((p) => !used.has(p));
}
