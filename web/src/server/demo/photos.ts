import type { Pool } from "pg";
import { withDbContext } from "../db/tenant";
import { MAX_ITEM_PHOTO_BYTES, detectImageType } from "../images";
import { DEMO_SHOPS, type DemoKey } from "./data";

/** Items with a photo, by key; the file is `public/demo/<shop>/<item>.webp`. None yet: the demo menus show no photos. */
export const DEMO_PHOTOS: Record<DemoKey, readonly string[]> = { restaurant: [], cafe: [] };

export type PhotoSource = (path: string) => Promise<Buffer>;

/**
 * The files are part of the site itself, so every place the server runs reads them the same way.
 * Not `appUrl()`: its file is for Next.js only, and the Worker's hourly job runs this outside it.
 */
const fromSite: PhotoSource = async (path) => {
  const response = await fetch(new URL(path, process.env.APP_URL ?? "http://localhost:3000"), { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};

/**
 * Puts back the photos a demo shop lacks: all of them the first time, later
 * only those of an item a visitor deleted. A photo that cannot be read is
 * logged and left out, because the menu is whole without it.
 */
export async function restoreDemoPhotos(pool: Pool, key: DemoKey, itemId: (item: string) => string, establishmentId: string, source: PhotoSource = fromSite, items = DEMO_PHOTOS[key]): Promise<number> {
  if (items.length === 0) return 0;
  const { rows } = await withDbContext(pool, { establishmentId }, (client) =>
    client.query<{ item_id: string }>("select item_id from menu_item_photos where establishment_id = $1", [establishmentId]),
  );
  const present = new Set(rows.map((r) => r.item_id));
  const missing = items.filter((item) => !present.has(itemId(item)));
  // Read before the transaction opens: nothing outside the database is waited for inside one.
  const read = await Promise.all(
    missing.map(async (item) => {
      try {
        const data = await source(`/demo/${DEMO_SHOPS[key].slug}/${item}.webp`);
        const type = detectImageType(data);
        if (!type || data.length > MAX_ITEM_PHOTO_BYTES) throw new Error(`${item}: not a usable photo`);
        return [{ id: itemId(item), type, data }];
      } catch (error) {
        console.error("demo photo left out:", error instanceof Error ? error.message : String(error));
        return [];
      }
    }),
  );
  const photos = read.flat();
  await withDbContext(pool, { establishmentId }, async (client) => {
    for (const photo of photos) {
      await client.query(
        `insert into menu_item_photos (item_id, establishment_id, media_type, data)
         select id, $2, $3, $4 from menu_items where id = $1 and establishment_id = $2 on conflict (item_id) do nothing`,
        [photo.id, establishmentId, photo.type, photo.data],
      );
    }
  });
  return photos.length;
}
