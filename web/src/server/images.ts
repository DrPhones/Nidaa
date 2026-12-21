/** Raster images the app stores or reads: logos, dish photos, menu photos. No SVG, which can carry scripts. */
export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";
export type StoredPhoto = { data: Buffer; mediaType: ImageMediaType };

/** A dish photo as stored on its menu item; the browser shrinks it before upload. */
export const MAX_ITEM_PHOTO_BYTES = 150_000;
/** Dish photos one shop may keep, so photos cannot fill the database. */
export const MAX_ITEM_PHOTOS = 400;

/**
 * Identifies the image type from its first bytes. The browser-declared type is
 * ignored: only real JPEG, PNG or WebP files are accepted.
 */
export function detectImageType(data: Buffer): ImageMediaType | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}
