/**
 * Gallery pictures and package posters: removing them and restoring older versions safely
 * (audit 2026-10-12, P1-1 and follow-up).
 *
 * Lifecycle
 *  - Upload: the file goes to the public "gallery" storage bucket, then the list is published (site_content).
 *    Every publish is copied into site_content_history by a database trigger, so older lists can be restored.
 *  - Delete: publish the list WITHOUT the picture first. Only after that worked is the file considered for deletion,
 *    and it is deleted only if NO list still points at it: not the live gallery or posters list, and not any of the
 *    versions the admin can restore (the last HISTORY_WINDOW saved versions of each). Otherwise it is kept, so a
 *    restore never brings back a broken picture. If we can't check (network error), the file is kept.
 *    A file counts as deleted only when storage's answer names it as removed: storage can answer "OK" and remove
 *    nothing (e.g. when the admin isn't allowed to see the file), so an answer without an error is not proof.
 *  - Restore: before an older list is loaded into the editor, every picture in it is checked; pictures whose file
 *    no longer exists are left out and the admin is told how many.
 *
 * Files kept this way are only unused storage, never a broken page. A file that falls out of the history window
 * is not deleted automatically (deferred clean-up can be done by hand; see docs/rollout/2026-10-12-admin-audit.md).
 */
export const GALLERY_PUBLIC_MARKER = (bucket: string) => `/storage/v1/object/public/${bucket}/`;
/** The admin's version history shows the last 30 saved versions of each section; those are restorable. */
export const HISTORY_WINDOW = 30;

/** Storage path of a public file URL, or null if the URL isn't one of ours (e.g. a built-in sample photo). */
export function storagePathFromUrl(src: string, bucket: string): string | null {
  const marker = GALLERY_PUBLIC_MARKER(bucket);
  const idx = src.indexOf(marker);
  return idx >= 0 ? decodeURIComponent(src.slice(idx + marker.length)) : null;
}

/** Every storage path that any of these lists (live or saved versions) points at. Ignores anything malformed. */
export function referencedPaths(lists: unknown[], bucket: string): Set<string> {
  const out = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const src = item && typeof item === "object" ? (item as { src?: unknown }).src : undefined;
      if (typeof src !== "string") continue;
      const path = storagePathFromUrl(src, bucket);
      if (path) out.add(path);
    }
  }
  return out;
}

/**
 * - removed: off the website, and storage confirmed it removed the file (or there was no stored file).
 * - not_published: the website couldn't be updated; nothing changed.
 * - kept_for_history: off the website; the file is kept on purpose because a restorable version still uses it.
 * - removed_file_kept: off the website; storage reported an error, so the file is treated as still there.
 * - file_not_confirmed: off the website; storage answered without an error but didn't confirm removing the file.
 */
export type RemoveResult =
  "removed" | "not_published" | "removed_file_kept" | "kept_for_history" | "file_not_confirmed";

/** True only when storage's answer to a removal names this path as removed. */
export function removalConfirmed(path: string, data: unknown): boolean {
  return (
    Array.isArray(data) &&
    data.some((o) => !!o && typeof o === "object" && (o as { name?: unknown }).name === path)
  );
}

export async function removePublishedPhoto(opts: {
  src: string;
  bucket: string;
  publish: () => Promise<boolean>;
  /** All lists that may still point at files: live gallery + posters and their restorable versions. null = couldn't load. */
  loadReferences: () => Promise<unknown[] | null>;
  /** Storage's removal: `data` is its list of removed objects. */
  deleteFile: (path: string) => Promise<{ data?: unknown; error: { message: string } | null }>;
}): Promise<RemoveResult> {
  if (!(await opts.publish())) return "not_published";
  const path = storagePathFromUrl(opts.src, opts.bucket);
  if (!path) return "removed";
  const lists = await opts.loadReferences();
  if (lists === null || referencedPaths(lists, opts.bucket).has(path)) return "kept_for_history";
  const { data, error } = await opts.deleteFile(path);
  if (error) return "removed_file_kept";
  return removalConfirmed(path, data) ? "removed" : "file_not_confirmed";
}

type HistoryClient = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (
        col: string,
        v: string,
      ) => {
        order: (
          col: string,
          o: { ascending: boolean },
        ) => {
          limit: (n: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
        };
      };
    };
  };
};

/** Live gallery + posters lists and their last HISTORY_WINDOW saved versions, or null if any of it can't be read. */
export async function loadPhotoReferences(sb: HistoryClient): Promise<unknown[] | null> {
  const lists: unknown[] = [];
  for (const key of ["gallery", "posters"]) {
    const live = await sb
      .from("site_content")
      .select("value")
      .eq("key", key)
      .order("key", { ascending: true })
      .limit(1);
    if (live.error) return null;
    for (const r of (live.data as Array<{ value: unknown }> | null) ?? []) lists.push(r.value);
    const hist = await sb
      .from("site_content_history")
      .select("value")
      .eq("key", key)
      .order("saved_at", { ascending: false })
      .limit(HISTORY_WINDOW);
    if (hist.error) return null;
    for (const r of (hist.data as Array<{ value: unknown }> | null) ?? []) lists.push(r.value);
  }
  return lists;
}

/**
 * Before restoring an older list: keep the pictures whose file still exists.
 * `exists` answers true / false, or null when it couldn't tell (kept, to be safe – a missing picture is shown as
 * a broken image, which is better than silently dropping a real one).
 */
export async function checkRestorable<T extends { src: string }>(
  items: T[],
  exists: (src: string) => Promise<boolean | null>,
): Promise<{ kept: T[]; missing: T[] }> {
  const answers = await Promise.all(items.map((i) => exists(i.src)));
  const kept: T[] = [];
  const missing: T[] = [];
  items.forEach((item, n) => (answers[n] === false ? missing : kept).push(item));
  return { kept, missing };
}

/** Is the file at this public URL still there? HEAD request; null if the network didn't answer. */
export async function publicFileExists(
  src: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean | null> {
  try {
    const res = await fetcher(src, { method: "HEAD", cache: "no-store" });
    if (res.ok) return true;
    if (res.status === 404 || res.status === 400) return false; // Supabase answers 400 "Object not found" for some missing objects
    return null;
  } catch {
    return null;
  }
}
