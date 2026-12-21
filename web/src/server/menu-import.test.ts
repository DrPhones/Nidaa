import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { ClaudeMenuExtractor } from "./claude-menu-extractor";
import { withTenant } from "./db/tenant";
import { MAX_ITEM_PHOTO_BYTES } from "./images";
import {
  confirmImportedPrices,
  deleteItem,
  getItemPhoto,
  getMenu,
  getPublicItemPhoto,
  getPublicMenu,
  itemInputSchema,
  removeItemPhoto,
  setItemPhoto,
  setItemPublished,
  updateItem,
} from "./menu";
import {
  MAX_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_IMPORTS_PER_DAY,
  MenuImportError,
  detectImageType,
  importMenuFromImages,
  importMenuFromUrl,
  normalizePrice,
  parseMenuUrl,
  type MenuExtraction,
  type MenuExtractor,
  type MenuImage,
} from "./menu-import";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

const sampleMenu: MenuExtraction = {
  sections: [
    {
      name_ar: "الأطباق الرئيسية",
      name_en: "Mains",
      items: [
        { name_ar: "برياني دجاج", name_en: "Chicken Biryani", description_ar: null, price: "٢٥٫٥٠ ر.س", photo: null },
        { name_ar: "مندي", name_en: null, description_ar: "صغير 30، كبير 55", price: null, photo: null },
      ],
    },
    { name_ar: "فارغ", name_en: null, items: [] },
  ],
};

/** Test double: returns a fixed extraction, or throws the given error. */
class FakeExtractor implements MenuExtractor {
  readonly model = "fake-model";
  calls = 0;
  received: MenuImage[][] = [];
  constructor(private readonly result: MenuExtraction | MenuImportError) {}
  urls: string[] = [];
  async extract(images: MenuImage[]) {
    this.calls++;
    this.received.push(images);
    if (this.result instanceof MenuImportError) throw this.result;
    return { menu: this.result, usage: { inputTokens: 1500, outputTokens: 400 } };
  }
  async extractFromUrl(url: string) {
    this.calls++;
    this.urls.push(url);
    if (this.result instanceof MenuImportError) throw this.result;
    return { menu: this.result, usage: { inputTokens: 9000, outputTokens: 700 } };
  }
}

let app: Pool;
let owner: Client;

async function newShop() {
  const id = randomUUID();
  const userId = randomUUID();
  await owner.query("insert into app_users (id, email) values ($1, $2)", [userId, `${userId}@example.com`]);
  await withTenant(app, id, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'Import', $2)", [id, `imp-${id.slice(0, 8)}`]);
    await c.query("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'owner')", [id, userId]);
  });
  return { establishmentId: id, userId, slug: `imp-${id.slice(0, 8)}` };
}

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 3 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("image and price checks", () => {
  it("recognises real image bytes and ignores everything else", () => {
    expect(detectImageType(JPEG)).toBe("image/jpeg");
    expect(detectImageType(PNG)).toBe("image/png");
    expect(detectImageType(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(detectImageType(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageType(Buffer.from("%PDF-1.7"))).toBeNull();
  });

  it("normalizes printed prices and refuses to guess", () => {
    expect(normalizePrice("٢٥٫٥٠ ر.س")).toBe("25.50");
    expect(normalizePrice("SR 18")).toBe("18");
    expect(normalizePrice("25 ريال")).toBe("25");
    expect(normalizePrice("15 - 25")).toBeNull();
    expect(normalizePrice("12.345")).toBeNull();
    expect(normalizePrice("")).toBeNull();
    expect(normalizePrice(null)).toBeNull();
  });
});

describe("importMenuFromImages", () => {
  it("reads up to twelve photos together, in order, and refuses more before calling the model", async () => {
    const shop = await newShop();
    const photo = (n: number): MenuImage => ({ data: Buffer.concat([JPEG, Buffer.from([n])]), mediaType: "image/jpeg" });
    const twelve = Array.from({ length: 12 }, (_, n) => photo(n));
    const extractor = new FakeExtractor(sampleMenu);
    expect(await importMenuFromImages(app, shop, twelve, extractor)).toEqual({ ok: true, sections: 1, items: 2, photos: 0 });
    expect(extractor.received).toEqual([twelve]);

    const refused = new FakeExtractor(sampleMenu);
    const thirteen = Array.from({ length: 13 }, (_, n) => photo(n));
    expect(await importMenuFromImages(app, shop, thirteen, refused)).toEqual({ ok: false, reason: "invalid_image" });
    expect(await importMenuFromImages(app, shop, [], refused)).toEqual({ ok: false, reason: "invalid_image" });
    const big = { data: Buffer.alloc(MAX_IMAGE_BYTES), mediaType: "image/jpeg" as const };
    expect(await importMenuFromImages(app, shop, [big, big, big], refused)).toEqual({ ok: false, reason: "invalid_image" });
    expect(refused.calls).toBe(0);
    expect(MAX_IMAGES).toBe(12);
    // Refused requests do not use up the daily allowance.
    const { rows } = await withTenant(app, shop.establishmentId, (c) => c.query<{ n: number }>("select count(*)::int as n from menu_imports"));
    expect(rows[0].n).toBe(1);
  });

  it("saves everything as drafts whose prices must be reviewed before publishing", async () => {
    const shop = await newShop();
    const result = await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    expect(result).toEqual({ ok: true, sections: 1, items: 2, photos: 0 });

    const menu = await getMenu(app, shop.establishmentId);
    expect(menu).toHaveLength(1);
    expect(menu[0].items.map((i) => [i.nameAr, i.price, i.status, i.priceNeedsReview])).toEqual([
      ["برياني دجاج", "25.50", "draft", true],
      ["مندي", "0.00", "draft", true],
    ]);

    const biryani = menu[0].items[0];
    expect(await setItemPublished(app, shop.establishmentId, biryani.id, true)).toEqual({
      ok: false,
      reason: "price_needs_review",
    });
    await updateItem(
      app,
      shop.establishmentId,
      biryani.id,
      itemInputSchema.parse({ sectionId: biryani.sectionId, nameAr: biryani.nameAr, price: biryani.price }),
      shop.userId,
    );
    expect(await setItemPublished(app, shop.establishmentId, biryani.id, true)).toEqual({ ok: true });
  });

  it("records each import with its token usage", async () => {
    const shop = await newShop();
    await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query("select status, model, input_tokens, output_tokens, items_created from menu_imports"),
    );
    expect(rows).toEqual([{ status: "done", model: "fake-model", input_tokens: 1500, output_tokens: 400, items_created: 2 }]);
  });

  it("stops at the daily limit without calling the model, failed attempts included", async () => {
    const shop = await newShop();
    const failing = new FakeExtractor(new MenuImportError("unreadable"));
    for (let i = 0; i < MAX_IMPORTS_PER_DAY; i++) {
      expect(await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], failing)).toEqual({
        ok: false,
        reason: "unreadable",
      });
    }
    const extractor = new FakeExtractor(sampleMenu);
    expect(await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], extractor)).toEqual({
      ok: false,
      reason: "daily_limit",
    });
    expect(extractor.calls).toBe(0);
  });

  it("writes nothing when the photo has no readable items", async () => {
    const shop = await newShop();
    const empty = new FakeExtractor({ sections: [{ name_ar: "x", name_en: null, items: [] }] });
    expect(await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], empty)).toEqual({
      ok: false,
      reason: "unreadable",
    });
    expect(await getMenu(app, shop.establishmentId)).toEqual([]);
  });
});

describe("what the model wrote is cleaned and a failed save is recorded", () => {
  it("stores text without control characters or direction overrides", async () => {
    const shop = await newShop();
    const hostile: MenuExtraction = {
      sections: [
        {
          name_ar: "مشروبات\u0000",
          name_en: "Dr\u202einks",
          items: [{ name_ar: "قهوة\u0000 عربية\n\tمحمصة", name_en: "Coffee\u2066", description_ar: "سطر\u0007 واحد", price: "18", photo: null }],
        },
      ],
    };
    expect(await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(hostile))).toMatchObject({ ok: true, items: 1 });
    const [section] = await getMenu(app, shop.establishmentId);
    expect([section.nameAr, section.nameEn]).toEqual(["مشروبات", "Dr inks"]);
    expect(section.items[0]).toMatchObject({ nameAr: "قهوة عربية محمصة", nameEn: "Coffee", descriptionAr: "سطر واحد" });
  });

  it("marks the import failed, with its cost, when saving fails, and leaves nothing half written", async () => {
    const shop = await newShop();
    // Make the database refuse one section name, the way any unexpected refusal would look.
    await owner.query(`create function test_refuse_section() returns trigger language plpgsql as $$ begin raise exception 'refused for the test'; end $$`);
    await owner.query(`create trigger test_refuse_section before insert on menu_sections for each row when (new.name_ar = 'يُرفض') execute function test_refuse_section()`);
    try {
      const menu: MenuExtraction = {
        sections: [
          { name_ar: "يُحفظ", name_en: null, items: [{ name_ar: "صنف", name_en: null, description_ar: null, price: "5", photo: null }] },
          { name_ar: "يُرفض", name_en: null, items: [{ name_ar: "صنف", name_en: null, description_ar: null, price: "5", photo: null }] },
        ],
      };
      await expect(importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(menu))).rejects.toThrow(/refused for the test/);
    } finally {
      await owner.query("drop trigger test_refuse_section on menu_sections");
      await owner.query("drop function test_refuse_section()");
    }
    expect(await getMenu(app, shop.establishmentId)).toEqual([]);
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ status: string; error_code: string; input_tokens: number }>("select status, error_code, input_tokens from menu_imports"),
    );
    expect(rows).toEqual([{ status: "failed", error_code: "unavailable", input_tokens: 1500 }]);
  });
});

describe("dish photos", () => {
  const thumb = (n: number) => ({ data: Buffer.concat([JPEG, Buffer.from([0xaa, n])]), mediaType: "image/jpeg" as const });
  const withThumb = (n: number): MenuImage => ({ data: Buffer.concat([JPEG, Buffer.from([n])]), mediaType: "image/jpeg", thumb: thumb(n) });
  const dish = (name: string, photo: number | null) => ({ name_ar: name, name_en: null, description_ar: null, price: "20", photo });

  it("a photo of one dish becomes that item's photo; a page several items share does not", async () => {
    const shop = await newShop();
    const extraction: MenuExtraction = {
      sections: [
        { name_ar: "الأطباق", name_en: null, items: [dish("كبسة", 1), dish("مندي", 2), dish("شاي", 3), dish("قهوة", 3), dish("ماء", 9)] },
      ],
    };
    const images = [1, 2, 3].map(withThumb);
    expect(await importMenuFromImages(app, shop, images, new FakeExtractor(extraction))).toEqual({
      ok: true,
      sections: 1,
      items: 5,
      photos: 2,
    });
    const items = (await getMenu(app, shop.establishmentId))[0].items;
    expect(items.map((i) => [i.nameAr, i.photoVersion !== null])).toEqual([
      ["كبسة", true],
      ["مندي", true],
      ["شاي", false],
      ["قهوة", false],
      ["ماء", false],
    ]);
    expect((await getItemPhoto(app, shop.establishmentId, items[0].id))?.data).toEqual(thumb(1).data);
    expect((await getItemPhoto(app, shop.establishmentId, items[1].id))?.data).toEqual(thumb(2).data);
    const logged = await withTenant(app, shop.establishmentId, (c) => c.query("select source, photos_attached from menu_imports"));
    expect(logged.rows).toEqual([{ source: "images", photos_attached: 2 }]);

    // Drafts stay private: the public route sees the photo only once the item is published.
    expect(await getPublicItemPhoto(app, shop.slug, items[0].id)).toBeNull();
    await confirmImportedPrices(app, shop.establishmentId, shop.userId, [{ itemId: items[0].id, price: "20.00" }], true);
    expect((await getPublicItemPhoto(app, shop.slug, items[0].id))?.data).toEqual(thumb(1).data);
    expect(await getPublicItemPhoto(app, shop.slug, items[1].id)).toBeNull();
    const other = await newShop();
    expect(await getPublicItemPhoto(app, other.slug, items[0].id)).toBeNull();
    expect(await getItemPhoto(app, other.establishmentId, items[0].id)).toBeNull();
    const menu = await getPublicMenu(app, shop.slug);
    // The address the menu gives a photo carries the version the photo route checks before caching for good.
    const shown = menu?.sections.flatMap((x) => x.items).find((x) => x.id === items[0].id);
    expect((await getPublicItemPhoto(app, shop.slug, items[0].id))?.version).toBe(shown?.photoVersion);
    expect(menu?.sections[0].items.map((i) => [i.nameAr, i.photoVersion !== null])).toEqual([["كبسة", true]]);
  });

  it("refuses a display photo over the size limit before calling the model", async () => {
    const shop = await newShop();
    const extractor = new FakeExtractor(sampleMenu);
    const big: MenuImage = { data: JPEG, mediaType: "image/jpeg", thumb: { data: Buffer.alloc(MAX_ITEM_PHOTO_BYTES + 1), mediaType: "image/jpeg" } };
    expect(await importMenuFromImages(app, shop, [big], extractor)).toEqual({ ok: false, reason: "invalid_image" });
    expect(extractor.calls).toBe(0);
  });

  it("the owner sets, replaces and removes an item's photo; only real images of their own items", async () => {
    const shop = await newShop();
    const other = await newShop();
    await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    const item = (await getMenu(app, shop.establishmentId))[0].items[0];

    expect(await setItemPhoto(app, shop.establishmentId, item.id, Buffer.from("<svg onload=alert(1)>"))).toEqual({ ok: false, reason: "not_an_image" });
    expect(await setItemPhoto(app, shop.establishmentId, item.id, Buffer.alloc(MAX_ITEM_PHOTO_BYTES + 1, 0xff))).toEqual({ ok: false, reason: "too_big" });
    expect(await setItemPhoto(app, other.establishmentId, item.id, JPEG)).toEqual({ ok: false, reason: "not_found" });
    expect(await setItemPhoto(app, shop.establishmentId, item.id, JPEG)).toEqual({ ok: true });
    expect(await setItemPhoto(app, shop.establishmentId, item.id, PNG)).toEqual({ ok: true });
    expect(await getItemPhoto(app, shop.establishmentId, item.id)).toEqual({ data: PNG, mediaType: "image/png" });

    expect(await removeItemPhoto(app, other.establishmentId, item.id)).toBe(false);
    expect(await removeItemPhoto(app, shop.establishmentId, item.id)).toBe(true);
    expect(await getItemPhoto(app, shop.establishmentId, item.id)).toBeNull();

    // Deleting the item takes its photo with it.
    await setItemPhoto(app, shop.establishmentId, item.id, JPEG);
    await deleteItem(app, shop.establishmentId, item.id);
    const left = await withTenant(app, shop.establishmentId, (c) => c.query<{ n: number }>("select count(*)::int as n from menu_item_photos"));
    expect(left.rows[0].n).toBe(0);
  });
});

describe("importMenuFromUrl", () => {
  it("accepts public web addresses only", () => {
    expect(parseMenuUrl("https://example-cafe.com/menu?lang=ar#top")?.href).toBe("https://example-cafe.com/menu?lang=ar");
    expect(parseMenuUrl("  cafe.sa/menu.pdf ")?.href).toBe("https://cafe.sa/menu.pdf");
    expect(parseMenuUrl("http://cafe.sa/")?.href).toBe("http://cafe.sa/");
    // An Arabic domain, including an Arabic top-level one, is a real address.
    expect(parseMenuUrl("https://مطعم.السعودية/menu")?.hostname).toMatch(/^xn--[a-z0-9-]+\.xn--[a-z0-9-]+$/);
    for (const bad of [
      "",
      "ftp://cafe.sa/menu",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "https://127.0.0.1/menu",
      "https://[::1]/menu",
      "https://10.0.0.5/",
      "https://localhost/menu",
      "https://intranet/menu",
      "https://printer.local/",
      "https://user:pass@cafe.sa/",
      "https://cafe.sa/" + "a".repeat(600),
    ]) {
      expect(parseMenuUrl(bad), bad).toBeNull();
    }
  });

  it("hands the cleaned address to the reader and saves drafts, recording only the host", async () => {
    const shop = await newShop();
    const extractor = new FakeExtractor(sampleMenu);
    expect(await importMenuFromUrl(app, shop, " cafe.sa/menu#x ", extractor)).toEqual({ ok: true, sections: 1, items: 2, photos: 0 });
    expect(extractor.urls).toEqual(["https://cafe.sa/menu"]);
    const items = (await getMenu(app, shop.establishmentId))[0].items;
    expect(items.every((i) => i.status === "draft" && i.priceNeedsReview)).toBe(true);
    const logged = await withTenant(app, shop.establishmentId, (c) => c.query("select source, source_host, status from menu_imports"));
    expect(logged.rows).toEqual([{ source: "url", source_host: "cafe.sa", status: "done" }]);
  });

  it("refuses a bad address without calling the model or using the daily allowance; an unreadable link is recorded", async () => {
    const shop = await newShop();
    const extractor = new FakeExtractor(sampleMenu);
    expect(await importMenuFromUrl(app, shop, "https://192.168.1.1/menu", extractor)).toEqual({ ok: false, reason: "invalid_url" });
    expect(extractor.calls).toBe(0);
    const failing = new FakeExtractor(new MenuImportError("link_unreadable"));
    expect(await importMenuFromUrl(app, shop, "https://cafe.sa/menu", failing)).toEqual({ ok: false, reason: "link_unreadable" });
    const logged = await withTenant(app, shop.establishmentId, (c) => c.query("select status, error_code from menu_imports"));
    expect(logged.rows).toEqual([{ status: "failed", error_code: "link_unreadable" }]);
  });
});

describe("confirmImportedPrices", () => {
  it("confirms and publishes the listed items in one go, for this shop only, and never an item already reviewed", async () => {
    const shop = await newShop();
    const other = await newShop();
    await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    await importMenuFromImages(app, other, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    const [biryani, mandi] = (await getMenu(app, shop.establishmentId))[0].items;
    const foreign = (await getMenu(app, other.establishmentId))[0].items[0];

    // The owner already reviewed the biryani by hand at 27.00: a stale review page must not overwrite it.
    await updateItem(
      app,
      shop.establishmentId,
      biryani.id,
      itemInputSchema.parse({ sectionId: biryani.sectionId, nameAr: biryani.nameAr, price: "27.00" }),
      shop.userId,
    );
    const result = await confirmImportedPrices(
      app,
      shop.establishmentId,
      shop.userId,
      [
        { itemId: biryani.id, price: "1.00" },
        { itemId: mandi.id, price: "30.00" },
        { itemId: foreign.id, price: "5.00" },
      ],
      true,
    );
    expect(result).toEqual({ confirmed: 1, published: 1 });
    const after = (await getMenu(app, shop.establishmentId))[0].items;
    expect(after.map((i) => [i.nameAr, i.price, i.status, i.priceNeedsReview])).toEqual([
      ["برياني دجاج", "27.00", "draft", false],
      ["مندي", "30.00", "published", false],
    ]);
    const untouched = (await getMenu(app, other.establishmentId))[0].items[0];
    expect([untouched.price, untouched.status, untouched.priceNeedsReview]).toEqual(["25.50", "draft", true]);

    // The price change is in the audit log with the owner as the actor.
    const audit = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ actor_user_id: string }>("select actor_user_id from audit_events where action = 'item.price_changed' and target_id = $1", [mandi.id]),
    );
    expect(audit.rows).toEqual([{ actor_user_id: shop.userId }]);
  });

  it("refuses a malformed price or id before touching anything; without publish the items stay drafts", async () => {
    const shop = await newShop();
    await importMenuFromImages(app, shop, [{ data: JPEG, mediaType: "image/jpeg" }], new FakeExtractor(sampleMenu));
    const [biryani] = (await getMenu(app, shop.establishmentId))[0].items;
    await expect(confirmImportedPrices(app, shop.establishmentId, shop.userId, [{ itemId: biryani.id, price: "12.345" }], true)).rejects.toThrow();
    await expect(confirmImportedPrices(app, shop.establishmentId, shop.userId, [{ itemId: "x", price: "12" }], true)).rejects.toThrow();
    // The same item listed twice with two prices: refused, not left to the database to pick one.
    await expect(
      confirmImportedPrices(app, shop.establishmentId, shop.userId, [{ itemId: biryani.id, price: "1.00" }, { itemId: biryani.id, price: "99.00" }], true),
    ).rejects.toThrow(/twice/);
    expect((await getMenu(app, shop.establishmentId))[0].items[0]).toMatchObject({ status: "draft", priceNeedsReview: true, price: "25.50" });
    expect(await confirmImportedPrices(app, shop.establishmentId, shop.userId, [{ itemId: biryani.id, price: "25.50" }], false)).toEqual({
      confirmed: 1,
      published: 0,
    });
    const item = (await getMenu(app, shop.establishmentId))[0].items[0];
    expect([item.status, item.priceNeedsReview]).toEqual(["draft", false]);
  });
});

/** Builds a real SDK client whose HTTP layer is replaced by `respond`. */
function sdkWith(respond: (req: { url: string; headers: Headers; body: Record<string, unknown> }) => Response) {
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const client = new Anthropic({
    apiKey: "test-key-not-real",
    maxRetries: 0,
    fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
      const req = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      seen.push(req);
      return respond(req);
    },
  });
  return { client, seen };
}

function messageResponse(text: string, stopReason = "end_turn"): Response {
  return contentResponse([{ type: "text", text }], stopReason);
}

function contentResponse(content: unknown[], stopReason = "end_turn"): Response {
  return new Response(
    JSON.stringify({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 2100, output_tokens: 350 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("ClaudeMenuExtractor (SDK request and response handling, no network)", () => {
  it("sends the image with a JSON schema and returns the parsed menu", async () => {
    const { client, seen } = sdkWith(() => messageResponse(JSON.stringify(sampleMenu)));
    const result = await new ClaudeMenuExtractor("claude-opus-5-5", client).extract([{ data: PNG, mediaType: "image/png" }]);

    expect(result.menu.sections[0].items[0].name_ar).toBe("برياني دجاج");
    expect(result.usage).toEqual({ inputTokens: 2100, outputTokens: 350 });
    const { url, headers, body } = seen[0];
    expect(url).toContain("/v1/messages");
    expect(headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.fallbacks).toBe("default");
    const content = (body.messages as { content: { type: string; source?: { data: string; media_type: string } }[] }[])[0]
      .content;
    expect(content[0].source).toEqual({ type: "base64", media_type: "image/png", data: PNG.toString("base64") });
    expect((body.output_config as { format: { type: string } }).format.type).toBe("json_schema");
  });

  it("sends several photos as image blocks in order, then says how many", async () => {
    const { client, seen } = sdkWith(() => messageResponse(JSON.stringify(sampleMenu)));
    const second = Buffer.concat([PNG, Buffer.from([7])]);
    await new ClaudeMenuExtractor("claude-opus-5-5", client).extract([
      { data: PNG, mediaType: "image/png" },
      { data: second, mediaType: "image/png" },
    ]);
    const content = (seen[0].body.messages as { content: { type: string; text?: string; source?: { data: string } }[] }[])[0].content;
    expect(content.map((c) => c.type)).toEqual(["image", "image", "text"]);
    expect(content[0].source?.data).toBe(PNG.toString("base64"));
    expect(content[1].source?.data).toBe(second.toString("base64"));
    expect(content[2].text).toContain("2 photos");
  });

  it("maps a refusal, a cut-off answer and a rejected key to clear errors", async () => {
    const refused = sdkWith(() => messageResponse("", "refusal"));
    await expect(new ClaudeMenuExtractor("m", refused.client).extract([{ data: PNG, mediaType: "image/png" }])).rejects.toMatchObject({
      code: "refused",
    });
    const cut = sdkWith(() => messageResponse('{"sections": [', "max_tokens"));
    await expect(new ClaudeMenuExtractor("m", cut.client).extract([{ data: PNG, mediaType: "image/png" }])).rejects.toMatchObject({
      code: "too_long",
    });
    const badKey = sdkWith(
      () =>
        new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    );
    await expect(new ClaudeMenuExtractor("m", badKey.client).extract([{ data: PNG, mediaType: "image/png" }])).rejects.toMatchObject({
      code: "not_configured",
    });
  });
});

describe("ClaudeMenuExtractor reading a link (no network)", () => {
  const fetchUse = { type: "server_tool_use", id: "srvtoolu_1", name: "web_fetch", input: { url: "https://cafe.sa/menu" } };
  const fetched = {
    type: "web_fetch_tool_result",
    tool_use_id: "srvtoolu_1",
    content: {
      type: "web_fetch_result",
      url: "https://cafe.sa/menu",
      retrieved_at: "2026-12-21T00:00:00Z",
      content: { type: "document", source: { type: "text", media_type: "text/plain", data: "برياني دجاج 25.50" }, title: null, citations: null },
    },
  };
  const fetchFailed = {
    type: "web_fetch_tool_result",
    tool_use_id: "srvtoolu_1",
    content: { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" },
  };

  it("lets the API fetch the address with the web fetch tool and reads the answer after it", async () => {
    const { client, seen } = sdkWith(() =>
      contentResponse([{ type: "text", text: "I will fetch the page." }, fetchUse, fetched, { type: "text", text: JSON.stringify(sampleMenu) }]),
    );
    const result = await new ClaudeMenuExtractor("claude-opus-5-5", client).extractFromUrl("https://cafe.sa/menu");
    expect(result.menu.sections[0].items[0].name_ar).toBe("برياني دجاج");
    expect(seen).toHaveLength(1);
    const body = seen[0].body as { tools: { type: string; name: string; max_uses: number }[]; messages: { content: string }[] };
    // The fetch tool may only open the menu's own site, so text on the page cannot send it elsewhere.
    expect(body.tools).toEqual([{ type: "web_fetch_20260318", name: "web_fetch", max_uses: 4, max_content_tokens: 80_000, allowed_domains: ["cafe.sa"] }]);
    await new ClaudeMenuExtractor("claude-opus-5-5", client).extractFromUrl("https://www.cafe.sa/menu.pdf");
    expect((seen[1].body as { tools: { allowed_domains: string[] }[] }).tools[0].allowed_domains).toEqual(["cafe.sa"]);
    expect(body.messages[0].content).toContain("https://cafe.sa/menu");
    expect((seen[0].body.output_config as { format: { type: string } }).format.type).toBe("json_schema");
  });

  it("continues a paused turn by sending it back, and adds up the usage", async () => {
    let call = 0;
    const { client, seen } = sdkWith(() =>
      ++call === 1 ? contentResponse([fetchUse], "pause_turn") : contentResponse([fetched, { type: "text", text: JSON.stringify(sampleMenu) }]),
    );
    const result = await new ClaudeMenuExtractor("claude-opus-5-5", client).extractFromUrl("https://cafe.sa/menu");
    expect(seen).toHaveLength(2);
    const second = seen[1].body.messages as { role: string }[];
    expect(second.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(result.usage).toEqual({ inputTokens: 4200, outputTokens: 700 });
  });

  it("says the link could not be opened when every fetch failed, and gives up on a turn that never finishes", async () => {
    const failed = sdkWith(() => contentResponse([fetchUse, fetchFailed, { type: "text", text: '{"sections":[]}' }]));
    await expect(new ClaudeMenuExtractor("m", failed.client).extractFromUrl("https://cafe.sa/menu")).rejects.toMatchObject({
      code: "link_unreadable",
    });
    const stuck = sdkWith(() => contentResponse([fetchUse], "pause_turn"));
    await expect(new ClaudeMenuExtractor("m", stuck.client).extractFromUrl("https://cafe.sa/menu")).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(stuck.seen).toHaveLength(4);
  });
});
