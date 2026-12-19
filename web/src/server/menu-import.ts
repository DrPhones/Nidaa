import type { Pool } from "pg";
import { z } from "zod";
import { withDbContext } from "./db/tenant";
import { priceSchema } from "./menu";

export const MAX_IMPORTS_PER_DAY = 10;
export const MAX_IMAGE_BYTES = 3_750_000; // base64 stays under the API's 5 MB image limit
/** A menu can take up to this many photos (pages or parts), read together in one request. */
export const MAX_IMAGES = 4;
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
        }),
      ),
    }),
  ),
});
export type MenuExtraction = z.infer<typeof menuExtractionSchema>;

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";
export type MenuImage = { data: Buffer; mediaType: ImageMediaType };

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
      | "invalid_image",
  ) {
    super(code);
  }
}

/** Reads the photos of one menu, in order. The production implementation calls Claude. */
export interface MenuExtractor {
  readonly model: string;
  extract(images: MenuImage[]): Promise<{ menu: MenuExtraction; usage: ExtractionUsage }>;
}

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

function clip(value: string | null, max: number): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

export type ImportResult =
  | { ok: true; sections: number; items: number }
  | { ok: false; reason: "daily_limit" | MenuImportError["code"] };

/**
 * Imports the photos of one menu (1 to MAX_IMAGES, in order) into an establishment as DRAFTS.
 *
 * 1. Short transaction: check the daily limit under a lock, record a pending import.
 * 2. Call the model, outside any transaction.
 * 3. Short transaction: insert the sections and items, all as drafts with
 *    price_needs_review = true (they cannot be published until the owner saves
 *    each one), and mark the import done; or mark it failed.
 */
export async function importMenuFromImages(
  pool: Pool,
  ctx: { establishmentId: string; userId: string },
  images: MenuImage[],
  extractor: MenuExtractor,
): Promise<ImportResult> {
  const total = images.reduce((n, i) => n + i.data.length, 0);
  if (images.length < 1 || images.length > MAX_IMAGES || total > MAX_TOTAL_IMAGE_BYTES) {
    return { ok: false, reason: "invalid_image" };
  }
  if (images.some((i) => i.data.length === 0 || i.data.length > MAX_IMAGE_BYTES)) return { ok: false, reason: "invalid_image" };
  const importId = await withDbContext(pool, { establishmentId: ctx.establishmentId }, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`menu-import:${ctx.establishmentId}`]);
    const { rows } = await client.query<{ n: number }>(
      "select count(*)::int as n from menu_imports where created_at > now() - interval '24 hours'",
    );
    if (rows[0].n >= MAX_IMPORTS_PER_DAY) return null;
    const inserted = await client.query<{ id: string }>(
      "insert into menu_imports (establishment_id, requested_by, model) values ($1, $2, $3) returning id",
      [ctx.establishmentId, ctx.userId, extractor.model],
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

  let extraction: { menu: MenuExtraction; usage: ExtractionUsage };
  try {
    extraction = await extractor.extract(images);
  } catch (error) {
    if (error instanceof MenuImportError) return fail(error.code);
    await fail("unavailable");
    throw error;
  }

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
        }))
        .filter((i): i is typeof i & { nameAr: string } => i.nameAr !== null),
    }))
    .filter((s) => s.items.length > 0);
  const itemCount = sections.reduce((n, s) => n + s.items.length, 0);
  if (itemCount === 0) return fail("unreadable", extraction.usage);
  if (itemCount > MAX_IMPORTED_ITEMS) return fail("too_many_items", extraction.usage);

  await withDbContext(pool, { establishmentId: ctx.establishmentId }, async (client) => {
    const { rows } = await client.query<{ next: number }>(
      "select coalesce(max(position) + 1, 0)::int as next from menu_sections",
    );
    let position = rows[0].next;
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
      await client.query(
        `insert into menu_items
           (establishment_id, section_id, name_ar, name_en, description_ar, price, price_needs_review, position)
         values ${tuples.join(", ")}`,
        values,
      );
    }
    await client.query(
      `update menu_imports set status = 'done', items_created = $2, input_tokens = $3, output_tokens = $4,
         finished_at = now() where id = $1`,
      [importId, itemCount, extraction.usage.inputTokens, extraction.usage.outputTokens],
    );
  });

  return { ok: true, sections: sections.length, items: itemCount };
}
