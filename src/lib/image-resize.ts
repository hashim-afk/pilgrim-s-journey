/**
 * Shrink phone photos in the browser before uploading.
 * Longest side is capped at MAX_SIDE px and the photo is re-encoded as JPEG.
 * Small files that are already web-sized are uploaded unchanged.
 */
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_SIDE = 1600;
const QUALITY = 0.82;
const SMALL_ENOUGH = 600 * 1024;

export class ImageReadError extends Error {}

export type PrepareOptions = { maxSide?: number; quality?: number; smallEnough?: number };
/** Settings for advertisement posters: keep them sharp so prices and dates stay readable. */
export const POSTER_OPTIONS: PrepareOptions = { maxSide: 2400, quality: 0.92, smallEnough: 4 * 1024 * 1024 };

export async function prepareImage(file: File, opts: PrepareOptions = {}): Promise<{ blob: Blob; type: string; name: string; resized: boolean }> {
  const maxSide = opts.maxSide ?? MAX_SIDE, quality = opts.quality ?? QUALITY, smallEnough = opts.smallEnough ?? SMALL_ENOUGH;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageReadError(file.name);
  }

  const { width, height } = bitmap;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const webFriendly = file.type === "image/jpeg" || file.type === "image/webp" || (opts.maxSide !== undefined && file.type === "image/png");
  if (scale === 1 && file.size <= smallEnough && webFriendly) {
    bitmap.close();
    return { blob: file, type: file.type, name: file.name, resized: false };
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) { bitmap.close(); throw new ImageReadError(file.name); }
  ctx.fillStyle = "#ffffff"; // PNGs with transparency get a white background as JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new ImageReadError(file.name);
  if (scale === 1 && blob.size >= file.size && webFriendly) {
    return { blob: file, type: file.type, name: file.name, resized: false };
  }
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return { blob, type: "image/jpeg", name, resized: true };
}
