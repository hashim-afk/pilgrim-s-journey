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

export async function prepareImage(file: File): Promise<{ blob: Blob; type: string; name: string; resized: boolean }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageReadError(file.name);
  }

  const { width, height } = bitmap;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const webFriendly = file.type === "image/jpeg" || file.type === "image/webp";
  if (scale === 1 && file.size <= SMALL_ENOUGH && webFriendly) {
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

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!blob) throw new ImageReadError(file.name);
  if (scale === 1 && blob.size >= file.size && webFriendly) {
    return { blob: file, type: file.type, name: file.name, resized: false };
  }
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return { blob, type: "image/jpeg", name, resized: true };
}
