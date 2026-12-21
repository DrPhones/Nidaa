import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import {
  MAX_SIZES_PER_ITEM,
  addOption,
  createItem,
  createSection,
  deleteItem,
  deleteOption,
  deleteSection,
  getMenu,
  getPublicMenu,
  itemInputSchema,
  publishAllDrafts,
  setItemPublished,
  setItemSoldOut,
  updateItem,
} from "./menu";

let app: Pool;
let owner: Client;
let shopA: { id: string; slug: string };
let shopB: { id: string; slug: string };

async function seedShop(slug: string) {
  const id = randomUUID();
  await withTenant(app, id, (c) => c.query("insert into establishments (id, name, slug) values ($1, $2, $3)", [id, slug, slug]));
  return { id, slug };
}

function item(sectionId: string, overrides: Record<string, unknown> = {}) {
  return itemInputSchema.parse({ sectionId, nameAr: "برياني دجاج", price: "25.50", ...overrides });
}

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 3 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
  shopA = await seedShop(`menu-a-${Date.now() % 1e6}`);
  shopB = await seedShop(`menu-b-${Date.now() % 1e6}`);
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("price validation", () => {
  it("accepts SAR with up to two decimals and rejects anything else instead of rounding", () => {
    for (const ok of ["0", "25", "25.5", "25.50", "99999999.99"]) {
      expect(itemInputSchema.shape.price.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["-1", "12.345", "1e3", "abc", "", " ", "1,5", "100000000"]) {
      expect(itemInputSchema.shape.price.safeParse(bad).success).toBe(false);
    }
  });
});

describe("menu management", () => {
  it("creates sections and items and reads them back exactly", async () => {
    const sectionId = await createSection(app, shopA.id, { nameAr: "الأطباق الرئيسية", nameEn: "Mains" });
    const created = await createItem(app, shopA.id, item(sectionId, { calories: "650", allergens: ["dairy"] }));
    expect(created.ok).toBe(true);
    const menu = await getMenu(app, shopA.id);
    const section = menu.find((s) => s.id === sectionId);
    expect(section?.items[0]).toMatchObject({
      nameAr: "برياني دجاج",
      price: "25.50",
      calories: 650,
      allergens: ["dairy"],
      status: "draft",
      soldOut: false,
    });
  });

  it("refuses to put an item in another establishment's section", async () => {
    const otherSection = await createSection(app, shopB.id, { nameAr: "قسم ب", nameEn: null });
    expect(await createItem(app, shopA.id, item(otherSection))).toEqual({ ok: false, reason: "section_not_found" });
  });

  it("cannot edit, delete or publish another establishment's item", async () => {
    const sectionB = await createSection(app, shopB.id, { nameAr: "قسم", nameEn: null });
    const itemB = await createItem(app, shopB.id, item(sectionB));
    if (!itemB.ok) throw new Error("setup");
    expect(await updateItem(app, shopA.id, itemB.id, item(sectionB, { price: "1" }), randomUUID())).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await deleteItem(app, shopA.id, itemB.id)).toBe(false);
    expect(await setItemPublished(app, shopA.id, itemB.id, true)).toEqual({ ok: false, reason: "not_found" });
    expect(await setItemSoldOut(app, shopA.id, itemB.id, true)).toBe(false);
  });

  it("will not delete a section that still has items", async () => {
    const sectionId = await createSection(app, shopA.id, { nameAr: "مشروبات", nameEn: null });
    const created = await createItem(app, shopA.id, item(sectionId));
    if (!created.ok) throw new Error("setup");
    expect(await deleteSection(app, shopA.id, sectionId)).toEqual({ ok: false, reason: "has_items" });
    await deleteItem(app, shopA.id, created.id);
    expect(await deleteSection(app, shopA.id, sectionId)).toEqual({ ok: true });
  });

  it("blocks publishing an item whose price still needs review, until the owner saves it", async () => {
    const sectionId = await createSection(app, shopA.id, { nameAr: "مستورد", nameEn: null });
    const created = await createItem(app, shopA.id, item(sectionId));
    if (!created.ok) throw new Error("setup");
    await owner.query("select set_config('app.establishment_id', $1, false)", [shopA.id]);
    await owner.query("update menu_items set price_needs_review = true where id = $1", [created.id]);
    expect(await setItemPublished(app, shopA.id, created.id, true)).toEqual({ ok: false, reason: "price_needs_review" });
    await updateItem(app, shopA.id, created.id, item(sectionId, { price: "30" }), randomUUID());
    expect(await setItemPublished(app, shopA.id, created.id, true)).toEqual({ ok: true });
  });

  it("publishes all drafts at once, except prices that still need review, and only for this establishment", async () => {
    const shop = await seedShop(`menu-pub-${Date.now() % 1e6}`);
    const other = await seedShop(`menu-pub-o-${Date.now() % 1e6}`);
    const sectionId = await createSection(app, shop.id, { nameAr: "قهوة", nameEn: null });
    const otherSection = await createSection(app, other.id, { nameAr: "قهوة", nameEn: null });
    const a = await createItem(app, shop.id, item(sectionId, { nameAr: "لاتيه" }));
    const b = await createItem(app, shop.id, item(sectionId, { nameAr: "موكا" }));
    const review = await createItem(app, shop.id, item(sectionId, { nameAr: "كورتادو" }));
    const otherDraft = await createItem(app, other.id, item(otherSection, { nameAr: "شاي" }));
    if (!a.ok || !b.ok || !review.ok || !otherDraft.ok) throw new Error("setup");
    await setItemPublished(app, shop.id, b.id, true);
    await owner.query("select set_config('app.establishment_id', $1, false)", [shop.id]);
    await owner.query("update menu_items set price_needs_review = true where id = $1", [review.id]);

    expect(await publishAllDrafts(app, shop.id)).toEqual({ published: 1, leftNeedingReview: 1 });
    const status = new Map((await getMenu(app, shop.id)).flatMap((s) => s.items).map((i) => [i.id, i.status]));
    expect(status.get(a.id)).toBe("published");
    expect(status.get(b.id)).toBe("published");
    expect(status.get(review.id)).toBe("draft");
    const otherItems = (await getMenu(app, other.id)).flatMap((s) => s.items);
    expect(otherItems.map((i) => i.status)).toEqual(["draft"]);

    // Nothing left to publish: a second press changes nothing.
    expect(await publishAllDrafts(app, shop.id)).toEqual({ published: 0, leftNeedingReview: 1 });
  });

  it("brings a sold-out item back at the start of the branch's own business day", async () => {
    const shop = await seedShop(`menu-so-${Date.now() % 1e6}`);
    await withTenant(app, shop.id, (c) =>
      c.query(
        "insert into branches (establishment_id, name, timezone, business_day_starts_at) values ($1, 'دبي', 'Asia/Dubai', '06:30')",
        [shop.id],
      ),
    );
    const sectionId = await createSection(app, shop.id, { nameAr: "حلويات", nameEn: null });
    const created = await createItem(app, shop.id, item(sectionId));
    if (!created.ok) throw new Error("setup");
    await setItemSoldOut(app, shop.id, created.id, true);
    await owner.query("select set_config('app.establishment_id', $1, false)", [shop.id]);
    const { rows } = await owner.query<{ local: string; hours_ahead: number }>(
      `select to_char(sold_out_until at time zone 'Asia/Dubai', 'HH24:MI') as local,
              (extract(epoch from sold_out_until - now()) / 3600)::float8 as hours_ahead
       from menu_items where id = $1`,
      [created.id],
    );
    expect(rows[0].local).toBe("06:30");
    expect(rows[0].hours_ahead).toBeGreaterThan(0);
    expect(rows[0].hours_ahead).toBeLessThanOrEqual(24);
  });

  it("marks an item sold out until 04:00 Riyadh time on the next business day", async () => {
    const sectionId = await createSection(app, shopA.id, { nameAr: "حلويات", nameEn: null });
    const created = await createItem(app, shopA.id, item(sectionId));
    if (!created.ok) throw new Error("setup");
    await setItemSoldOut(app, shopA.id, created.id, true);
    await owner.query("select set_config('app.establishment_id', $1, false)", [shopA.id]);
    const { rows } = await owner.query<{ local: string; hours_ahead: number }>(
      `select to_char(sold_out_until at time zone 'Asia/Riyadh', 'HH24:MI') as local,
              (extract(epoch from sold_out_until - now()) / 3600)::float8 as hours_ahead
       from menu_items where id = $1`,
      [created.id],
    );
    expect(rows[0].local).toBe("04:00");
    expect(rows[0].hours_ahead).toBeGreaterThan(0);
    expect(rows[0].hours_ahead).toBeLessThanOrEqual(24);

    // Once that time passes, the item is available again without anyone acting.
    await owner.query("update menu_items set sold_out_until = now() - interval '1 second' where id = $1", [created.id]);
    const menu = await getMenu(app, shopA.id);
    expect(menu.flatMap((s) => s.items).find((i) => i.id === created.id)?.soldOut).toBe(false);
  });
});

describe("sizes and add-ons", () => {
  const option = (itemId: string, kind: "size" | "addon", nameAr: string, price: string) => ({
    itemId,
    kind,
    nameAr,
    nameEn: null,
    price,
  });

  it("adds sizes and add-ons, reads them back with the item (sizes first), and deletes them with the item", async () => {
    const sectionId = await createSection(app, shopA.id, { nameAr: "مشروبات", nameEn: null });
    const latte = await createItem(app, shopA.id, item(sectionId, { nameAr: "لاتيه", price: "14" }));
    if (!latte.ok) throw new Error("setup");
    expect((await addOption(app, shopA.id, option(latte.id, "addon", "شوت إضافي", "3"))).ok).toBe(true);
    expect((await addOption(app, shopA.id, option(latte.id, "size", "صغير", "14"))).ok).toBe(true);
    expect((await addOption(app, shopA.id, option(latte.id, "size", "كبير", "18.50"))).ok).toBe(true);
    expect(await addOption(app, shopA.id, option(latte.id, "size", "كبير", "19"))).toEqual({ ok: false, reason: "duplicate" });

    const read = (await getMenu(app, shopA.id)).flatMap((s) => s.items).find((i) => i.id === latte.id);
    expect(read?.options.map((o) => [o.kind, o.nameAr, o.price])).toEqual([
      ["size", "صغير", "14.00"],
      ["size", "كبير", "18.50"],
      ["addon", "شوت إضافي", "3.00"],
    ]);

    const extra = read?.options.find((o) => o.kind === "addon");
    expect(await deleteOption(app, shopB.id, extra!.id)).toBe(false); // another establishment
    expect(await deleteOption(app, shopA.id, extra!.id)).toBe(true);

    await deleteItem(app, shopA.id, latte.id);
    await owner.query("select set_config('app.establishment_id', $1, false)", [shopA.id]);
    const left = await owner.query("select 1 from menu_item_options where item_id = $1", [latte.id]);
    expect(left.rowCount).toBe(0);
  });

  it("refuses another establishment's item and holds the per-item limit under concurrent adds", async () => {
    const sectionB = await createSection(app, shopB.id, { nameAr: "قسم ب", nameEn: null });
    const itemB = await createItem(app, shopB.id, item(sectionB));
    if (!itemB.ok) throw new Error("setup");
    expect(await addOption(app, shopA.id, option(itemB.id, "size", "كبير", "5"))).toEqual({ ok: false, reason: "not_found" });

    const results = await Promise.all(
      Array.from({ length: MAX_SIZES_PER_ITEM + 4 }, (_, i) => addOption(app, shopB.id, option(itemB.id, "size", `حجم ${i}`, "10"))),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(MAX_SIZES_PER_ITEM);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "too_many")).toBe(true);
  });

  it("the public menu shows options of published items only", async () => {
    const sectionId = await createSection(app, shopA.id, { nameAr: "عصيرات", nameEn: null });
    const live = await createItem(app, shopA.id, item(sectionId, { nameAr: "برتقال" }));
    const draft = await createItem(app, shopA.id, item(sectionId, { nameAr: "مانجو" }));
    if (!live.ok || !draft.ok) throw new Error("setup");
    await addOption(app, shopA.id, option(live.id, "size", "كبير", "12"));
    await addOption(app, shopA.id, option(draft.id, "size", "كبير", "12"));
    await setItemPublished(app, shopA.id, live.id, true);

    const menu = await getPublicMenu(app, shopA.slug);
    const shown = menu?.sections.flatMap((s) => s.items).find((i) => i.id === live.id);
    expect(shown?.options.map((o) => o.nameAr)).toEqual(["كبير"]);

    const client = await app.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.public_slug', $1, true)", [shopA.slug]);
      const hidden = await client.query("select 1 from menu_item_options where item_id = $1", [draft.id]);
      const write = await client.query("delete from menu_item_options").then((r) => r.rowCount);
      await client.query("rollback");
      expect([hidden.rowCount, write]).toEqual([0, 0]);
    } finally {
      client.release();
    }
  });
});

describe("public menu", () => {
  it("shows only published items of the requested establishment", async () => {
    const sectionId = await createSection(app, shopA.id, { nameAr: "عام", nameEn: null });
    const draft = await createItem(app, shopA.id, item(sectionId, { nameAr: "مسودة" }));
    const live = await createItem(app, shopA.id, item(sectionId, { nameAr: "منشور" }));
    if (!draft.ok || !live.ok) throw new Error("setup");
    await setItemPublished(app, shopA.id, live.id, true);

    const sectionB = await createSection(app, shopB.id, { nameAr: "قسم ب", nameEn: null });
    const itemB = await createItem(app, shopB.id, item(sectionB, { nameAr: "صنف ب" }));
    if (!itemB.ok) throw new Error("setup");
    await setItemPublished(app, shopB.id, itemB.id, true);

    const menu = await getPublicMenu(app, shopA.slug);
    const names = menu?.sections.flatMap((s) => s.items.map((i) => i.nameAr)) ?? [];
    expect(names).toContain("منشور");
    expect(names).not.toContain("مسودة");
    expect(names).not.toContain("صنف ب");
  });

  it("exposes nothing beyond the menu to an anonymous visitor", async () => {
    const leaked = await app.query("select 1"); // sanity: connection works
    expect(leaked.rowCount).toBe(1);
    const client = await app.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.public_slug', $1, true)", [shopA.slug]);
      const branches = await client.query("select 1 from branches");
      const memberships = await client.query("select 1 from memberships");
      const drafts = await client.query("select 1 from menu_items where status = 'draft'");
      const others = await client.query("select 1 from establishments where slug <> $1", [shopA.slug]);
      const write = await client
        .query("update menu_items set price = 0")
        .then((r) => r.rowCount);
      await client.query("rollback");
      expect([branches.rowCount, memberships.rowCount, drafts.rowCount, others.rowCount, write]).toEqual([0, 0, 0, 0, 0]);
    } finally {
      client.release();
    }
  });

  it("returns null for an unknown or malformed slug", async () => {
    expect(await getPublicMenu(app, "no-such-shop-here")).toBeNull();
    expect(await getPublicMenu(app, "../etc")).toBeNull();
  });
});
