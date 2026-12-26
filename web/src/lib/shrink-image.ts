/**
 * Shrinks a photo in the browser before upload: faster on mobile data, and the
 * server only ever stores small images. The server still checks the real file
 * type and size. Browser-only (canvas).
 */
export async function shrinkImage(file: Blob, maxSide: number, quality: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas unavailable");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("could not encode image");
  return blob;
}

/** Same limit as the server (MAX_ITEM_PHOTO_BYTES); the server checks it again. */
export const DISH_PHOTO_BYTES = 150_000;

/**
 * A dish photo as shown on the menu: at most 720px on its longest side, made
 * smaller step by step until it fits the size limit.
 */
export async function dishPhoto(file: Blob): Promise<File> {
  for (const [side, quality] of [
    [720, 0.8],
    [720, 0.65],
    [600, 0.6],
    [480, 0.55],
    [360, 0.5],
  ] as const) {
    const blob = await shrinkImage(file, side, quality);
    if (blob.size <= DISH_PHOTO_BYTES) return new File([blob], "dish.jpg", { type: "image/jpeg" });
  }
  throw new Error("photo too large");
}
