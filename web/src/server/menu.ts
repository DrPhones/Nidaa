import type { Pool } from "pg";
import { z } from "zod";
import type { BusinessKind } from "@/lib/business-kind";
import { isPgError, withDbContext } from "./db/tenant";
import { MAX_ITEM_PHOTO_BYTES, MAX_ITEM_PHOTOS, detectImageType, type ImageMediaType, type StoredPhoto } from "./images";

export const ALLERGENS = [
  "gluten",
  "dairy",
  "eggs",
  "nuts",
  "peanuts",
  "sesame",
  "soy",
  "fish",
  "shellfish",
  "mustard",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

/** Short marks on an item, in the order they show. */
export const BADGES = ["popular", "new", "signature", "seasonal", "spicy", "vegetarian"] as const;
export type Badge = (typeof BADGES)[number];
export const BADGE_LABELS: Record<Badge, { ar: string; en: string }> = {
  popular: { ar: "الأكثر طلباً", en: "Most ordered" },
  new: { ar: "جديد", en: "New" },
  signature: { ar: "مميّزنا", en: "Our signature" },
  seasonal: { ar: "موسمي", en: "Seasonal" },
  spicy: { ar: "حار", en: "Spicy" },
  vegetarian: { ar: "نباتي", en: "Vegetarian" },
};

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  gluten: "قمح (غلوتين)",
  dairy: "حليب",
  eggs: "بيض",
  nuts: "مكسرات",
  peanuts: "فول سوداني",
  sesame: "سمسم",
  soy: "صويا",
  fish: "سمك",
  shellfish: "قشريات",
  mustard: "خردل",
};

export const ALLERGEN_LABELS_EN: Record<Allergen, string> = {
  gluten: "wheat (gluten)",
  dairy: "milk",
  eggs: "eggs",
  nuts: "nuts",
  peanuts: "peanuts",
  sesame: "sesame",
  soy: "soy",
  fish: "fish",
  shellfish: "shellfish",
  mustard: "mustard",
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

/**
 * Prices are SAR with at most two decimals, sent to PostgreSQL as text so they
 * are never rounded through a float. More decimals are rejected, not rounded.
 */
export const priceSchema = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, "السعر رقم موجب بحد أقصى منزلتين عشريتين");

export const sectionInputSchema = z.object({
  nameAr: z.string().trim().min(1, "اكتب اسم القسم").max(80),
  nameEn: optionalText(80),
});
export type SectionInput = z.infer<typeof sectionInputSchema>;

export const itemInputSchema = z.object({
  sectionId: z.uuid(),
  nameAr: z.string().trim().min(1, "اكتب اسم الصنف").max(120),
  nameEn: optionalText(120),
  descriptionAr: optionalText(500),
  descriptionEn: optionalText(500),
  price: priceSchema,
  // A whole number typed in a form (already in Latin digits), or empty.
  calories: z
    .string()
    .trim()
    .regex(/^\d{0,5}$/, "السعرات رقم صحيح، مثل 350")
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || v <= 10000, "السعرات حتى 10000"),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length).default([]),
  badges: z.array(z.enum(BADGES)).max(BADGES.length).default([]),
});
export type ItemInput = z.infer<typeof itemInputSchema>;

/** A size (full price in that size), an add-on (extra on top), or a choice of one of the item's groups (extra, usually zero). */
export type MenuOption = { id: string; kind: OptionKind; nameAr: string; nameEn: string | null; price: string };
export type OptionKind = "size" | "addon" | "choice";
/** A question about the item: kind of milk, sugar level, how it is cooked. */
export type MenuGroup = { id: string; nameAr: string; nameEn: string | null; required: boolean; maxChoices: number; choices: MenuOption[] };
export const MAX_SIZES_PER_ITEM = 8;
export const MAX_ADDONS_PER_ITEM = 20;
export const MAX_GROUPS_PER_ITEM = 8;
export const MAX_CHOICES_PER_GROUP = 15;

export const optionInputSchema = z.object({
  itemId: z.uuid(),
  kind: z.enum(["size", "addon", "choice"]),
  /** The group a choice belongs to. */
  groupId: z.uuid().nullish().transform((v) => v ?? null),
  nameAr: z.string().trim().min(1, "اكتب اسم الخيار").max(60),
  nameEn: optionalText(60),
  price: priceSchema,
}).refine((o) => (o.kind === "choice") === (o.groupId !== null), { message: "اختر المجموعة", path: ["groupId"] });
export type OptionInput = z.infer<typeof optionInputSchema>;

export type MenuItem = {
  id: string;
  sectionId: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  price: string;
  calories: number | null;
  allergens: Allergen[];
  status: "draft" | "published";
  priceNeedsReview: boolean;
  soldOut: boolean;
  /** Set when the item has a photo; changes when the photo does, so its address can be cached for good. */
  photoVersion: number | null;
  /** Sizes and add-ons. */
  options: MenuOption[];
  groups: MenuGroup[];
  badges: Badge[];
};

export type MenuSection = { id: string; nameAr: string; nameEn: string | null; items: MenuItem[] };

type ItemRow = {
  id: string;
  section_id: string;
  name_ar: string;
  name_en: string | null;
  description_ar: string | null;
  description_en: string | null;
  price: string;
  calories: number | null;
  allergens: Allergen[];
  status: "draft" | "published";
  price_needs_review: boolean;
  sold_out: boolean;
  badges: Badge[];
};

const ITEM_COLUMNS = `id, section_id, name_ar, name_en, description_ar, description_en, price, calories,
  allergens, status, price_needs_review, badges, coalesce(sold_out_until > now(), false) as sold_out`;

function toItem(r: ItemRow): MenuItem {
  return {
    id: r.id,
    sectionId: r.section_id,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    descriptionAr: r.description_ar,
    descriptionEn: r.description_en,
    price: r.price,
    calories: r.calories,
    allergens: r.allergens,
    status: r.status,
    priceNeedsReview: r.price_needs_review,
    soldOut: r.sold_out,
    photoVersion: null,
    options: [],
    groups: [],
    badges: r.badges,
  };
}

/** Five queries, no N+1: sections, items, groups, options and which items have a photo (never the photo bytes), grouped in memory. */
async function readMenu(client: import("pg").PoolClient): Promise<MenuSection[]> {
  const sections = await client.query<{ id: string; name_ar: string; name_en: string | null }>(
    "select id, name_ar, name_en from menu_sections order by position, created_at, id",
  );
  const items = await client.query<ItemRow>(`select ${ITEM_COLUMNS} from menu_items order by position, created_at, id`);
  const groups = await client.query<{ id: string; item_id: string; name_ar: string; name_en: string | null; required: boolean; max_choices: number }>(
    "select id, item_id, name_ar, name_en, required, max_choices from menu_item_groups order by position, created_at, id",
  );
  const groupsByItem = new Map<string, MenuGroup[]>();
  const groupById = new Map<string, MenuGroup>();
  for (const g of groups.rows) {
    const group: MenuGroup = { id: g.id, nameAr: g.name_ar, nameEn: g.name_en, required: g.required, maxChoices: g.max_choices, choices: [] };
    groupById.set(g.id, group);
    groupsByItem.set(g.item_id, [...(groupsByItem.get(g.item_id) ?? []), group]);
  }
  const options = await client.query<{ id: string; item_id: string; group_id: string | null; kind: OptionKind; name_ar: string; name_en: string | null; price: string }>(
    "select id, item_id, group_id, kind, name_ar, name_en, price from menu_item_options order by kind desc, position, created_at, id",
  );
  const byItem = new Map<string, MenuOption[]>();
  for (const o of options.rows) {
    const option: MenuOption = { id: o.id, kind: o.kind, nameAr: o.name_ar, nameEn: o.name_en, price: o.price };
    if (o.group_id) {
      groupById.get(o.group_id)?.choices.push(option);
      continue;
    }
    const list = byItem.get(o.item_id) ?? [];
    list.push(option);
    byItem.set(o.item_id, list);
  }
  const photos = await client.query<{ item_id: string; version: string }>(
    "select item_id, (extract(epoch from updated_at) * 1000)::bigint::text as version from menu_item_photos",
  );
  const photoVersion = new Map(photos.rows.map((p) => [p.item_id, Number(p.version)]));
  const bySection = new Map<string, MenuItem[]>();
  for (const row of items.rows) {
    const list = bySection.get(row.section_id) ?? [];
    list.push({ ...toItem(row), photoVersion: photoVersion.get(row.id) ?? null, options: byItem.get(row.id) ?? [], groups: groupsByItem.get(row.id) ?? [] });
    bySection.set(row.section_id, list);
  }
  return sections.rows.map((s) => ({ id: s.id, nameAr: s.name_ar, nameEn: s.name_en, items: bySection.get(s.id) ?? [] }));
}

/** The owner's full menu, drafts included. */
export function getMenu(pool: Pool, establishmentId: string): Promise<MenuSection[]> {
  return withDbContext(pool, { establishmentId }, readMenu);
}

export type PublicMenu = { name: string; tagline: string | null; businessKind: BusinessKind; sections: MenuSection[] };

/**
 * The menu a customer sees. Runs with only the public slug set, so row level
 * security returns published items of that one establishment and nothing else.
 */
export async function getPublicMenu(pool: Pool, slug: string): Promise<PublicMenu | null> {
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return null;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows } = await client.query<{ name: string; tagline: string | null; business_kind: BusinessKind }>(
      "select name, tagline, business_kind from establishments where slug = $1",
      [slug],
    );
    if (!rows[0]) return null;
    const sections = (await readMenu(client)).filter((s) => s.items.length > 0);
    return { name: rows[0].name, tagline: rows[0].tagline, businessKind: rows[0].business_kind, sections };
  });
}

export async function createSection(pool: Pool, establishmentId: string, input: SectionInput): Promise<string> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `insert into menu_sections (establishment_id, name_ar, name_en, position)
       values ($1, $2, $3, (select coalesce(max(position) + 1, 0) from menu_sections))
       returning id`,
      [establishmentId, input.nameAr, input.nameEn],
    );
    return rows[0].id;
  });
}

export async function updateSection(
  pool: Pool,
  establishmentId: string,
  sectionId: string,
  input: SectionInput,
): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query("update menu_sections set name_ar = $2, name_en = $3 where id = $1", [
      sectionId,
      input.nameAr,
      input.nameEn,
    ]);
    return res.rowCount === 1;
  });
}

export type DeleteSectionResult = { ok: true } | { ok: false; reason: "not_found" | "has_items" };

export async function deleteSection(pool: Pool, establishmentId: string, sectionId: string): Promise<DeleteSectionResult> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      const res = await client.query("delete from menu_sections where id = $1", [sectionId]);
      return res.rowCount === 1 ? ({ ok: true } as const) : ({ ok: false, reason: "not_found" } as const);
    });
  } catch (error) {
    if (isPgError(error, "23503")) return { ok: false, reason: "has_items" };
    throw error;
  }
}

export type SaveItemResult = { ok: true; id: string } | { ok: false; reason: "not_found" | "section_not_found" };

export async function createItem(pool: Pool, establishmentId: string, input: ItemInput): Promise<SaveItemResult> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `insert into menu_items
           (establishment_id, section_id, name_ar, name_en, description_ar, description_en, price, calories, allergens, badges, position)
         values ($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9, $10,
                 (select coalesce(max(position) + 1, 0) from menu_items where section_id = $2))
         returning id`,
        [
          establishmentId,
          input.sectionId,
          input.nameAr,
          input.nameEn,
          input.descriptionAr,
          input.descriptionEn,
          input.price,
          input.calories,
          input.allergens,
          input.badges,
        ],
      );
      return { ok: true, id: rows[0].id } as const;
    });
  } catch (error) {
    // Composite FK: the section must belong to this establishment.
    if (isPgError(error, "23503")) return { ok: false, reason: "section_not_found" };
    throw error;
  }
}

/** `actingUserId` is the signed-in owner; a price change is recorded in the audit log with them as the actor. */
export async function updateItem(
  pool: Pool,
  establishmentId: string,
  itemId: string,
  input: ItemInput,
  actingUserId: string,
): Promise<SaveItemResult> {
  try {
    return await withDbContext(pool, { establishmentId, userId: actingUserId }, async (client) => {
      // Saving the form is the owner confirming the price, so the review flag clears.
      const res = await client.query(
        `update menu_items set section_id = $2, name_ar = $3, name_en = $4, description_ar = $5,
           description_en = $6, price = $7::numeric, calories = $8, allergens = $9, badges = $10, price_needs_review = false
         where id = $1`,
        [
          itemId,
          input.sectionId,
          input.nameAr,
          input.nameEn,
          input.descriptionAr,
          input.descriptionEn,
          input.price,
          input.calories,
          input.allergens,
          input.badges,
        ],
      );
      return res.rowCount === 1 ? ({ ok: true, id: itemId } as const) : ({ ok: false, reason: "not_found" } as const);
    });
  } catch (error) {
    if (isPgError(error, "23503")) return { ok: false, reason: "section_not_found" };
    throw error;
  }
}

export async function deleteItem(pool: Pool, establishmentId: string, itemId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query("delete from menu_items where id = $1", [itemId]);
    return res.rowCount === 1;
  });
}

export type PublishResult = { ok: true } | { ok: false; reason: "not_found" | "price_needs_review" };

export async function setItemPublished(
  pool: Pool,
  establishmentId: string,
  itemId: string,
  published: boolean,
): Promise<PublishResult> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      const res = await client.query("update menu_items set status = $2 where id = $1", [
        itemId,
        published ? "published" : "draft",
      ]);
      return res.rowCount === 1 ? ({ ok: true } as const) : ({ ok: false, reason: "not_found" } as const);
    });
  } catch (error) {
    if (isPgError(error, "23514")) return { ok: false, reason: "price_needs_review" };
    throw error;
  }
}

/**
 * Marks an item sold out until the start of the next business day, so it comes
 * back on its own; or clears it. The business day is the branch's own, as in
 * the reports: its time zone and the hour its day starts. Menu items belong to
 * the whole establishment, so with several branches the item comes back at the
 * earliest next day start among them. With no branch yet: 04:00 Riyadh time.
 */
export async function setItemSoldOut(
  pool: Pool,
  establishmentId: string,
  itemId: string,
  soldOut: boolean,
): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query(
      `update menu_items set sold_out_until = case when $2::boolean then coalesce(
         (select min(
            (((now() at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date + 1
              + b.business_day_starts_at) at time zone b.timezone)
          from branches b
          where b.establishment_id = menu_items.establishment_id),
         (date_trunc('day', (now() at time zone 'Asia/Riyadh') - interval '4 hours')
           + interval '1 day' + interval '4 hours') at time zone 'Asia/Riyadh')
         else null end
       where id = $1`,
      [itemId, soldOut],
    );
    return res.rowCount === 1;
  });
}

/**
 * Publishes every draft item whose price does not need review, in one go.
 * Like publishing one item, this is not written to the audit log. Returns how
 * many were published and how many drafts are left (prices to review first).
 */
export async function publishAllDrafts(
  pool: Pool,
  establishmentId: string,
): Promise<{ published: number; leftNeedingReview: number }> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    // RLS already limits rows to this establishment; the filter repeats it so a
    // mistake in the database context can never publish another shop's drafts.
    const res = await client.query(
      "update menu_items set status = 'published' where establishment_id = $1 and status = 'draft' and not price_needs_review",
      [establishmentId],
    );
    const left = await client.query<{ n: number }>(
      "select count(*)::int as n from menu_items where establishment_id = $1 and status = 'draft'",
      [establishmentId],
    );
    return { published: res.rowCount ?? 0, leftNeedingReview: left.rows[0].n };
  });
}

export type AddOptionResult = { ok: true; id: string } | { ok: false; reason: "not_found" | "too_many" | "duplicate" };
const OPTION_LIMIT: Record<OptionKind, number> = { size: MAX_SIZES_PER_ITEM, addon: MAX_ADDONS_PER_ITEM, choice: MAX_CHOICES_PER_GROUP };

/** Adds a size, an add-on or a group's choice to an item. The item row is locked so the per-item limit holds under concurrent adds. */
export async function addOption(pool: Pool, establishmentId: string, option: Omit<OptionInput, "groupId"> & { groupId?: string | null }): Promise<AddOptionResult> {
  const input = { ...option, groupId: option.groupId ?? null };
  try {
    return await withDbContext(pool, { establishmentId }, async (client): Promise<AddOptionResult> => {
      const item = await client.query("select id from menu_items where id = $1 for update", [input.itemId]);
      if (item.rowCount !== 1) return { ok: false, reason: "not_found" };
      if (input.groupId) {
        const group = await client.query("select 1 from menu_item_groups where id = $1 and item_id = $2", [input.groupId, input.itemId]);
        if (group.rowCount !== 1) return { ok: false, reason: "not_found" };
      }
      const { rows } = await client.query<{ n: number; next: number }>(
        `select count(*)::int as n, coalesce(max(position) + 1, 0)::int as next from menu_item_options
         where item_id = $1 and kind = $2 and group_id is not distinct from $3`,
        [input.itemId, input.kind, input.groupId],
      );
      if (rows[0].n >= OPTION_LIMIT[input.kind]) return { ok: false, reason: "too_many" };
      const inserted = await client.query<{ id: string }>(
        `insert into menu_item_options (establishment_id, item_id, kind, name_ar, name_en, price, position, group_id)
         values ($1, $2, $3, $4, $5, $6::numeric, $7, $8) returning id`,
        [establishmentId, input.itemId, input.kind, input.nameAr, input.nameEn, input.price, rows[0].next, input.groupId],
      );
      return { ok: true, id: inserted.rows[0].id };
    });
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

export async function deleteOption(pool: Pool, establishmentId: string, optionId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query("delete from menu_item_options where id = $1", [optionId]);
    return res.rowCount === 1;
  });
}

// ---- Dish photos ----

export type SetPhotoResult = { ok: true } | { ok: false; reason: "too_big" | "not_an_image" | "not_found" | "too_many" };

/**
 * Stores an item's photo after checking its real type from its bytes (PNG, JPEG
 * or WebP only) and its size. The count is checked under a per-shop lock, so
 * two uploads at once cannot pass the limit together.
 */
export async function setItemPhoto(pool: Pool, establishmentId: string, itemId: string, data: Buffer): Promise<SetPhotoResult> {
  if (data.length === 0 || data.length > MAX_ITEM_PHOTO_BYTES) return { ok: false, reason: "too_big" };
  const mediaType = detectImageType(data);
  if (!mediaType) return { ok: false, reason: "not_an_image" };
  return withDbContext(pool, { establishmentId }, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`item-photos:${establishmentId}`]);
    const item = await client.query("select 1 from menu_items where id = $1 and establishment_id = $2", [itemId, establishmentId]);
    if (item.rowCount !== 1) return { ok: false, reason: "not_found" } as const;
    const kept = await client.query<{ n: number }>("select count(*)::int as n from menu_item_photos where item_id <> $1", [itemId]);
    if (kept.rows[0].n >= MAX_ITEM_PHOTOS) return { ok: false, reason: "too_many" } as const;
    await client.query(
      `insert into menu_item_photos (item_id, establishment_id, media_type, data) values ($1, $2, $3, $4)
       on conflict (item_id) do update set media_type = excluded.media_type, data = excluded.data, updated_at = now()`,
      [itemId, establishmentId, mediaType, data],
    );
    return { ok: true } as const;
  });
}

export async function removeItemPhoto(pool: Pool, establishmentId: string, itemId: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query("delete from menu_item_photos where item_id = $1 and establishment_id = $2", [itemId, establishmentId]);
    return res.rowCount === 1;
  });
}

/** A published item's photo for the public menu: only the slug is set, so row level security hides drafts and other shops. */
export async function getPublicItemPhoto(pool: Pool, slug: string, itemId: string): Promise<(StoredPhoto & { version: number }) | null> {
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug) || !z.uuid().safeParse(itemId).success) return null;
  return withDbContext(pool, { publicSlug: slug }, async (client) => {
    const { rows } = await client.query<{ data: Buffer; media_type: ImageMediaType; version: string }>(
      "select data, media_type, (extract(epoch from updated_at) * 1000)::bigint::text as version from menu_item_photos where item_id = $1",
      [itemId],
    );
    return rows[0] ? { data: rows[0].data, mediaType: rows[0].media_type, version: Number(rows[0].version) } : null;
  });
}

/** Any item's photo (drafts too) for the signed-in owner's own pages. */
export async function getItemPhoto(pool: Pool, establishmentId: string, itemId: string): Promise<StoredPhoto | null> {
  if (!z.uuid().safeParse(itemId).success) return null;
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ data: Buffer; media_type: ImageMediaType }>(
      "select data, media_type from menu_item_photos where item_id = $1 and establishment_id = $2",
      [itemId, establishmentId],
    );
    return rows[0] ? { data: rows[0].data, mediaType: rows[0].media_type } : null;
  });
}

// ---- Reviewing imported prices in one go ----

export const MAX_PRICES_PER_CONFIRM = 500;

export type ConfirmPricesResult = { confirmed: number; published: number };

/**
 * The owner looked at a list of imported items and confirmed their prices
 * together: each listed item gets the price shown to them, loses its "needs
 * review" flag and, with `publish`, goes live. Only items still waiting for
 * review are touched, so a stale page cannot overwrite a price set meanwhile.
 * One statement, one transaction: all of them or none. Price changes are
 * recorded in the audit log with `actingUserId`, as for a single item.
 */
export async function confirmImportedPrices(
  pool: Pool,
  establishmentId: string,
  actingUserId: string,
  entries: { itemId: string; price: string }[],
  publish: boolean,
): Promise<ConfirmPricesResult> {
  if (entries.length === 0) return { confirmed: 0, published: 0 };
  if (entries.length > MAX_PRICES_PER_CONFIRM) throw new Error("too many prices in one confirmation");
  for (const entry of entries) {
    z.uuid().parse(entry.itemId);
    priceSchema.parse(entry.price);
  }
  // Two prices for one item would let the database pick either.
  if (new Set(entries.map((entry) => entry.itemId)).size !== entries.length) throw new Error("an item is listed twice in one confirmation");
  return withDbContext(pool, { establishmentId, userId: actingUserId }, async (client) => {
    const res = await client.query(
      `update menu_items m
       set price = v.price::numeric, price_needs_review = false,
           status = case when $4::boolean then 'published'::menu_item_status else m.status end
       from unnest($1::uuid[], $2::text[]) as v(id, price)
       where m.id = v.id and m.establishment_id = $3 and m.price_needs_review`,
      [entries.map((e) => e.itemId), entries.map((e) => e.price), establishmentId, publish],
    );
    const confirmed = res.rowCount ?? 0;
    return { confirmed, published: publish ? confirmed : 0 };
  });
}
