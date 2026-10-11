/**
 * Removing a published photo or poster (audit 2026-10-12, P1-1).
 *
 * Order matters: publish the list WITHOUT the photo first, and only delete the file once that has worked.
 * Before, the file was deleted first; if publishing then failed, the live website kept showing a photo
 * whose file was gone (a broken image). If the file delete fails after a successful publish, nothing visible
 * breaks – the file is just left unused in storage.
 */
export const GALLERY_PUBLIC_MARKER = (bucket: string) => `/storage/v1/object/public/${bucket}/`;

/** Storage path of a public file URL, or null if the URL isn't one of ours (e.g. a built-in sample photo). */
export function storagePathFromUrl(src: string, bucket: string): string | null {
  const marker = GALLERY_PUBLIC_MARKER(bucket);
  const idx = src.indexOf(marker);
  return idx >= 0 ? decodeURIComponent(src.slice(idx + marker.length)) : null;
}

export type RemoveResult = "removed" | "not_published" | "removed_file_kept";

export async function removePublishedPhoto(opts: {
  src: string;
  bucket: string;
  publish: () => Promise<boolean>;
  deleteFile: (path: string) => Promise<{ error: { message: string } | null }>;
}): Promise<RemoveResult> {
  if (!(await opts.publish())) return "not_published";
  const path = storagePathFromUrl(opts.src, opts.bucket);
  if (!path) return "removed";
  const { error } = await opts.deleteFile(path);
  return error ? "removed_file_kept" : "removed";
}
