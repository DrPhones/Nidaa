import type { Pool } from "pg";
import { z } from "zod";
import { withDbContext } from "./db/tenant";
import { MAX_ITEM_PHOTO_BYTES, MAX_ITEM_PHOTOS, type ImageMediaType, type StoredPhoto } from "./images";
import { priceSchema } from "./menu";

export { detectImageType, type ImageMediaType, type StoredPhoto } from "./images";

export const MAX_IMPORTS_PER_DAY = 10;
export const MAX_IMAGE_BYTES = 3_750_000; // base64 stays under the API's 5 MB image limit
/**
 * One import takes up to this many photos, read together in one request: pages
 * of a printed menu, or photos of single dishes with their name and price.
 */
export const MAX_IMAGES = 12;
/** All photos of one import together; the server action body limit sits just above it. */
export const MAX_TOTAL_IMAGE_BYTES = 7_500_000;
export const MAX_IMPORTED_ITEMS = 400;

/** What the model must return. Kept flat and simple for structured outputs. */
export const menuExtractionSchema = z.object({
  sections: z.array(
    z.object({
      name_ar: z.string(),
      name_en: z.string().nullable(),
      items: z.array(
        z.object({
          name_ar: z.string(),
          name_en: z.string().nullable(),
          description_ar: z.string().nullable(),
          price: z.string().nullable(),
          // The 1-based number of the photo that shows this one dish, when there is one.
          photo: z.number().int().nullable(),
        }),
      ),
    }),
  ),
});
export type MenuExtraction = z.infer<typeof menuExtractionSchema>;

/**
 * A photo to read. `thumb` is the same photo shrunk for display: when the model
 * says the photo shows one dish, the thumb becomes that item's photo.
 */
export type MenuImage = { data: Buffer; mediaType: ImageMediaType; thumb?: StoredPhoto };

export type ExtractionUsage = { inputTokens: number; outputTokens: number };

export class MenuImportError extends Error {
  constructor(
    readonly code:
      | "not_configured"
      | "refused"
      | "unreadable"
      | "too_long"
      | "too_many_items"
      | "busy"
      | "unavailable"
      | "invalid_image"
      | "invalid_url"
      | "link_unreadable",
  ) {
    super(code);
  }
}

export type Extracted = { menu: MenuExtraction; usage: ExtractionUsage };

/** Reads a menu from photos or from a web address. The production implementation calls Claude. */
export interface MenuExtractor {
  readonly model: string;
  /** The photos of one menu, in order. */
  extract(images: MenuImage[]): Promise<Extracted>;
  /** A public page or PDF that shows the menu. The model's provider fetches it; this server never does. */
  extractFromUrl(url: string): Promise<Extracted>;
}

/**
 * Checks a menu link before it is handed to the model: http(s) only, a public
 * host name (not an IP address, not a bare or local name), no sign-in part.
 * Returns the cleaned address, or null.
 */
export function parseMenuUrl(raw: string): URL | null {
  const text = raw.trim();
  if (text.length === 0 || text.length > 500) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24}|xn--[a-z0-9-]{1,59})$/.test(host)) return null;
  if (/\.(local|localhost|internal|lan|home|test|invalid|example)$/.test(host)) return null;
  url.hash = "";
  return url;
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/**
 * Turns a printed price ("٢٥٫٥٠ ر.س", "SR 25", "25.00") into "25.50" form, or
 * null when it is not one clear number. Never guesses: ranges, sizes and
 * anything ambiguous become null and the owner fills them in.
 */
export function normalizePrice(raw: string | null): string | null {
  if (raw === null) return null;
  let s = raw.trim();
  s = s.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
  s = s.replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
  s = s.replace(/[٫]/g, ".");
  s = s.replace(/(ر\.?\s?س\.?|ريال|SAR|SR|﷼)/gi, "").trim();
  return priceSchema.safeParse(s).success ? s : null;
}

/**
 * Text read by the model, made safe to store and show: control characters
 * (a NUL would make PostgreSQL refuse the whole import) and the characters
 * that override text direction (they can make a line read as something else)
 * become spaces.
 */
function clip(value: string | null, max: number): string | null {
  if (value === null) return null;
  const trimmed = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (trimmed === "") return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

export type ImportResult =
  | { ok: true; sections: number; items: number; photos: number }
  | { ok: false; reason: "daily_limit" | MenuImportError["code"] };

type ImportContext = { establishmentId: string; userId: string };

/**
 * Imports the photos of one menu (1 to MAX_IMAGES, in order) into an establishment as DRAFTS.
 * A photo of a single dish also becomes that item's photo.
 */
export async function importMenuFromImages(
  pool: Pool,
  ctx: ImportContext,
  images: MenuImage[],
  extractor: MenuExtractor,
): Promise<ImportResult> {
  const total = images.reduce((n, i) => n + i.data.length, 0);
  if (images.length < 1 || images.length > MAX_IMAGES || total > MAX_TOTAL_IMAGE_BYTES) {
    return { ok: false, reason: "invalid_image" };
  }
  if (images.some((i) => i.data.length === 0 || i.data.length > MAX_IMAGE_BYTES)) return { ok: false, reason: "invalid_image" };
  if (images.some((i) => i.thumb && (i.thumb.data.length === 0 || i.thumb.data.length > MAX_ITEM_PHOTO_BYTES))) {
    return { ok: false, reason: "invalid_image" };
  }
  return runImport(pool, ctx, { source: "images", host: null }, extractor, () => extractor.extract(images), images);
}

/**
 * Imports the menu shown at a web address (a page or a PDF) as DRAFTS. The
 * address is only checked here; the model's provider fetches it.
 */
export async function importMenuFromUrl(
  pool: Pool,
  ctx: ImportContext,
  rawUrl: string,
  extractor: MenuExtractor,
): Promise<ImportResult> {
  const url = parseMenuUrl(rawUrl);
  if (!url) return { ok: false, reason: "invalid_url" };
  return runImport(pool, ctx, { source: "url", host: url.hostname }, extractor, () => extractor.extractFromUrl(url.href), []);
}

/**
 * 1. Short transaction: check the daily limit under a lock, record a pending import.
 * 2. Call the model, outside any transaction.
 * 3. Short transaction: insert the sections and items, all as drafts with
 *    price_needs_review = true (they cannot be published until the owner
 *    confirms their prices), attach dish photos, and mark the import done; or
 *    mark it failed.
 */
async function runImport(
  pool: Pool,
  ctx: ImportContext,
  origin: { source: "images" | "url"; host: string | null },
  extractor: MenuExtractor,
  read: () => Promise<Extracted>,
  images: MenuImage[],
): Promise<ImportResult> {
  const importId = await withDbContext(pool, { establishmentId: ctx.establishmentId }, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`menu-import:${ctx.establishmentId}`]);
    const { rows } = await client.query<{ n: number }>(
      "select count(*)::int as n from menu_imports where created_at > now() - interval '24 hours'",
    );
    if (rows[0].n >= MAX_IMPORTS_PER_DAY) return null;
    const inserted = await client.query<{ id: string }>(
      "insert into menu_imports (establishment_id, requested_by, model, source, source_host) values ($1, $2, $3, $4, $5) returning id",
      [ctx.establishmentId, ctx.userId, extractor.model, origin.source, origin.host],
    );
    return inserted.rows[0].id;
  });
  if (importId === null) return { ok: false, reason: "daily_limit" };

  const fail = async (code: MenuImportError["code"], usage?: ExtractionUsage): Promise<ImportResult> => {
    await withDbContext(pool, { establishmentId: ctx.establishmentId }, (client) =>
      client.query(
        `update menu_imports set status = 'failed', error_code = $2, input_tokens = $3, output_tokens = $4,
           finished_at = now() where id = $1`,
        [importId, code, usage?.inputTokens ?? null, usage?.outputTokens ?? null],
      ),
    );
    return { ok: false, reason: code };
  };

  let extraction: Extracted;
  try {
    extraction = await read();
  } catch (error) {
    if (error instanceof MenuImportError) return fail(error.code);
    await fail("unavailable");
    throw error;
  }

  // A photo is a dish photo only when exactly one item points at it; a photo
  // several items point at is a menu page, whatever the model said.
  const uses = new Map<number, number>();
  for (const s of extraction.menu.sections) {
    for (const i of s.items) if (i.photo !== null) uses.set(i.photo, (uses.get(i.photo) ?? 0) + 1);
  }
  const photoFor = (index: number | null): StoredPhoto | null =>
    index !== null && uses.get(index) === 1 ? (images[index - 1]?.thumb ?? null) : null;

  const sections = extraction.menu.sections
    .map((s) => ({
      nameAr: clip(s.name_ar, 80) ?? clip(s.name_en, 80) ?? "قسم",
      nameEn: clip(s.name_en, 80),
      items: s.items
        .map((i) => ({
          nameAr: clip(i.name_ar, 120) ?? clip(i.name_en, 120),
          nameEn: clip(i.name_en, 120),
          descriptionAr: clip(i.description_ar, 500),
          price: normalizePrice(i.price) ?? "0",
          photo: photoFor(i.photo),
        }))
        .filter((i): i is typeof i & { nameAr: string } => i.nameAr !== null),
    }))
    .filter((s) => s.items.length > 0);
  const itemCount = sections.reduce((n, s) => n + s.items.length, 0);
  if (itemCount === 0) return fail("unreadable", extraction.usage);
  if (itemCount > MAX_IMPORTED_ITEMS) return fail("too_many_items", extraction.usage);

  const save = () => withDbContext(pool, { establishmentId: ctx.establishmentId }, async (client) => {
    // The same lock as a manual photo upload, so the two cannot pass the photo limit together.
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`item-photos:${ctx.establishmentId}`]);
    const { rows } = await client.query<{ next: number }>(
      "select coalesce(max(position) + 1, 0)::int as next from menu_sections",
    );
    let position = rows[0].next;
    const kept = await client.query<{ n: number }>("select count(*)::int as n from menu_item_photos");
    let room = MAX_ITEM_PHOTOS - kept.rows[0].n;
    let attached = 0;
    for (const section of sections) {
      const created = await client.query<{ id: string }>(
        "insert into menu_sections (establishment_id, name_ar, name_en, position) values ($1, $2, $3, $4) returning id",
        [ctx.establishmentId, section.nameAr, section.nameEn, position++],
      );
      const sectionId = created.rows[0].id;
      // One multi-row insert per section instead of one query per item.
      const values: unknown[] = [];
      const tuples = section.items.map((item, index) => {
        values.push(ctx.establishmentId, sectionId, item.nameAr, item.nameEn, item.descriptionAr, item.price, index);
        const b = index * 7;
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}::numeric, true, $${b + 7})`;
      });
      const inserted = await client.query<{ id: string; position: number }>(
        `insert into menu_items
           (establishment_id, section_id, name_ar, name_en, description_ar, price, price_needs_review, position)
         values ${tuples.join(", ")}
         returning id, position`,
        values,
      );
      for (const row of inserted.rows) {
        const photo = section.items[row.position]?.photo;
        if (!photo || room <= 0) continue;
        await client.query(
          "insert into menu_item_photos (item_id, establishment_id, media_type, data) values ($1, $2, $3, $4)",
          [row.id, ctx.establishmentId, photo.mediaType, photo.data],
        );
        room--;
        attached++;
      }
    }
    await client.query(
      `update menu_imports set status = 'done', items_created = $2, input_tokens = $3, output_tokens = $4,
         photos_attached = $5, finished_at = now() where id = $1`,
      [importId, itemCount, extraction.usage.inputTokens, extraction.usage.outputTokens, attached],
    );
    return attached;
  });

  // Saving failed (the database refused a value, or was unreachable): the import is
  // marked failed with what it cost, instead of staying "pending" for good.
  let photos: number;
  try {
    photos = await save();
  } catch (error) {
    await fail("unavailable", extraction.usage);
    throw error;
  }
  return { ok: true, sections: sections.length, items: itemCount, photos };
}
